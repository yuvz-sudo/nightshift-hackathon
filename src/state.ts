import { closeSync, fsyncSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** `already_fixed`: an earlier accepted fix of this run also dealt with this issue. */
export type IssueStatus = 'queued' | 'fixing' | 'verifying' | 'accepted' | 'already_fixed' | 'rejected';

/** The accepted fix that also dealt with another issue. */
export interface Cover {
  readonly commit: string;
  /** The issue that commit was made for. */
  readonly issue: string;
}

export interface Issue {
  readonly key: string;
  /** The SonarQube project key of the target this issue belongs to. */
  readonly target: string;
  readonly rule: string;
  readonly message: string;
  /** Path inside the target repository. Empty when the issue is on the project itself. */
  readonly file: string;
  readonly startLine?: number;
  readonly endLine?: number;
  /** Where the flagged text starts in the first line and ends in the last, counted from 0. */
  readonly startColumn?: number;
  readonly endColumn?: number;
  readonly severity: string;
  readonly type: string;
  readonly effortMinutes?: number;
}

export interface SkippedIssue extends Issue {
  readonly reason: string;
}

/** `waiting` is time lost to usage limits and lost connections. It is not part of the other phases. */
export type Phase = 'fixing' | 'checking' | 'review' | 'waiting';

export interface IssueRecord extends Issue {
  status: IssueStatus;
  /** Why it was rejected. While it is being fixed again: why the first attempt was. */
  reason?: string;
  /** How often it moved to `fixing`. A wait or a crash does not count. */
  attempts: number;
  timesMs: Record<Phase, number>;
  /** The accepted fix on the integration branch. */
  commit?: string;
  /** What SonarQube itself says about the accepted fix. */
  sonarqube?: string;
  /** What the crew itself could show about the accepted fix. */
  evidence?: string;
  /** Only with the status `already_fixed`. */
  coveredBy?: Cover;
}

/** The first try and one retry. */
export const MAX_ATTEMPTS = 2;

/** What SonarQube said about exactly one pushed commit. */
export interface GateCheck {
  readonly commit: string;
  readonly verdict: 'passed' | 'failed' | 'no result';
  /** Why it failed, or why there is no result. */
  readonly detail?: string;
  /** The new issues SonarQube lists for the pull request. They do not always fail the gate. */
  readonly newIssues: readonly string[];
}

/**
 * One round of pushing a target's integration branch and having SonarQube judge it. `step` is what happens next,
 * saved before it starts, so a restart repeats at most one step, and each looks first at what is already there.
 */
export interface Publication {
  readonly id: number;
  readonly target: string;
  readonly repository: string;
  readonly branch: string;
  /** The keys of the accepted fixes in it. */
  readonly issues: readonly string[];
  readonly head: string;
  readonly step: 'pushing' | 'opening' | 'checking' | 'repairing' | 'merging' | 'confirming' | 'finished';
  /** When this step began. Its time limit counts from here, also after a restart. */
  readonly since: string;
  readonly checks: readonly GateCheck[];
  readonly pullRequest?: { readonly number: number; readonly url: string };
  /** Fixes that caused the failed gate and are to be taken out, or were. */
  readonly takenOut?: readonly string[];
  readonly mergeCommit?: string;
  /** `stopped`: something other than SonarQube's verdict ended it. */
  readonly outcome?: 'merged' | 'left for a person' | 'not passed' | 'stopped';
  readonly reason?: string;
  /** After the merge: which issues SonarQube reports as closed on the default branch, and which not. */
  readonly closed?: readonly string[];
  readonly notClosed?: readonly string[];
}

export interface RunState {
  status: 'running' | 'completed';
  planned: boolean;
  restarts: number;
  startedAt: string;
  /** The crew stays on duty at least until then. Fixed when the run starts, so a restart cannot move it. */
  watchUntil?: string;
  /** When SonarQube was last read. */
  lastScanAt?: string;
  issues: IssueRecord[];
  skipped: SkippedIssue[];
  /** Missing in runs from before pull requests. */
  publications?: Publication[];
}

const newRecord = (issue: Issue): IssueRecord => ({
  ...issue,
  status: 'queued',
  attempts: 0,
  timesMs: { fixing: 0, checking: 0, review: 0, waiting: 0 },
});

const MOVES: Record<IssueStatus, readonly IssueStatus[]> = {
  queued: ['fixing'],
  fixing: ['verifying', 'already_fixed', 'rejected'],
  verifying: ['accepted', 'rejected', 'fixing'],
  accepted: [],
  already_fixed: [],
  rejected: [],
};

export function isFinished(issue: IssueRecord): boolean {
  return MOVES[issue.status].length === 0;
}

/** Writes to a temp file, then renames, so a reader sees the old content or the new, never part of one. */
export function writeFileAtomic(path: string, text: string): void {
  const temp = `${path}.tmp`;
  const file = openSync(temp, 'w');
  try {
    writeFileSync(file, text);
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
  renameSync(temp, path);
  const directory = openSync(dirname(path), 'r');
  try {
    fsyncSync(directory);
  } finally {
    closeSync(directory);
  }
}

export function writeJsonAtomic(path: string, value: unknown): void {
  writeFileAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
}

/** Returns undefined when the file does not exist. Any other failure throws. */
export function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

export class StateStore {
  readonly #path: string;
  #state: RunState;

  private constructor(path: string, state: RunState) {
    this.#path = path;
    this.#state = state;
  }

  static path(runDir: string): string {
    return join(runDir, 'state.json');
  }

  static create(runDir: string, watchMs = 0): StateStore {
    const now = Date.now();
    const store = new StateStore(StateStore.path(runDir), {
      status: 'running',
      planned: false,
      restarts: 0,
      startedAt: new Date(now).toISOString(),
      ...(watchMs > 0 ? { watchUntil: new Date(now + watchMs).toISOString() } : {}),
      issues: [],
      skipped: [],
    });
    store.#save(store.#state);
    return store;
  }

  static load(runDir: string): StateStore | undefined {
    const state = readJson<RunState>(StateStore.path(runDir));
    return state && new StateStore(StateStore.path(runDir), state);
  }

  get state(): Readonly<RunState> {
    return this.#state;
  }

  setQueue(issues: readonly Issue[], skipped: readonly SkippedIssue[] = []): void {
    if (this.#state.planned) throw new Error('The queue is already planned.');
    const all = [...issues, ...skipped];
    if (new Set(all.map((issue) => issue.key)).size !== all.length) {
      throw new Error('The queue has duplicate issue keys.');
    }
    this.#save({
      ...this.#state,
      planned: true,
      lastScanAt: new Date().toISOString(),
      issues: issues.map(newRecord),
      skipped: [...skipped],
    });
  }

  /** Every issue this run has queued or skipped so far. */
  seen(): Set<string> {
    return new Set([...this.#state.issues, ...this.#state.skipped].map((issue) => issue.key));
  }

  /** Adds what a later scan found. Issues the run already knows stay as they are. */
  addToQueue(issues: readonly Issue[], skipped: readonly SkippedIssue[] = []): void {
    const seen = this.seen();
    const isNew = ({ key }: Issue) => !seen.has(key) && Boolean(seen.add(key));
    this.#save({
      ...this.#state,
      issues: [...this.#state.issues, ...issues.filter(isNew).map(newRecord)],
      skipped: [...this.#state.skipped, ...skipped.filter(isNew)],
    });
  }

  recordScan(): void {
    this.#save({ ...this.#state, lastScanAt: new Date().toISOString() });
  }

  issue(key: string): IssueRecord {
    const issue = this.#state.issues.find((candidate) => candidate.key === key);
    if (!issue) throw new Error(`Unknown issue ${key}.`);
    return issue;
  }

  move(key: string, to: IssueStatus, details: Pick<IssueRecord, 'reason' | 'commit' | 'sonarqube' | 'evidence' | 'coveredBy'> = {}): void {
    const issue = this.issue(key);
    if (!MOVES[issue.status].includes(to)) {
      throw new Error(`Issue ${key} cannot move from ${issue.status} to ${to}.`);
    }
    if (to === 'fixing' && issue.attempts >= MAX_ATTEMPTS) {
      throw new Error(`Issue ${key} has used its ${MAX_ATTEMPTS} attempts.`);
    }
    const next: IssueRecord = { ...issue, ...details, status: to, attempts: issue.attempts + (to === 'fixing' ? 1 : 0) };
    // The reason of a rejected first attempt no longer applies.
    if (to === 'accepted') delete next.reason;
    this.#replace(issue, next);
  }

  addTime(key: string, phase: Phase, ms: number): void {
    const issue = this.issue(key);
    this.#replace(issue, { ...issue, timesMs: { ...issue.timesMs, [phase]: issue.timesMs[phase] + Math.round(ms) } });
  }

  /** Takes every unfinished issue of a target out of the queue. Returns their keys. */
  skipTarget(target: string, reason: string): string[] {
    const dropped = this.#state.issues.filter((issue) => issue.target === target && !isFinished(issue));
    this.#save({
      ...this.#state,
      issues: this.#state.issues.filter((issue) => !dropped.includes(issue)),
      skipped: [...this.#state.skipped, ...dropped.map((issue) => ({ ...issue, reason }))],
    });
    return dropped.map((issue) => issue.key);
  }

  #replace(issue: IssueRecord, next: IssueRecord): void {
    this.#save({ ...this.#state, issues: this.#state.issues.map((other) => (other === issue ? next : other)) });
  }

  addPublication(publication: Omit<Publication, 'id' | 'step' | 'since' | 'checks'>): Publication {
    const publications = this.#state.publications ?? [];
    const added: Publication = { ...publication, id: publications.length + 1, step: 'pushing', since: new Date().toISOString(), checks: [] };
    this.#save({ ...this.#state, publications: [...publications, added] });
    return added;
  }

  publication(id: number): Publication {
    const publication = this.#state.publications?.find((candidate) => candidate.id === id);
    if (!publication) throw new Error(`Unknown publication ${id}.`);
    return publication;
  }

  /**
   * Saves what happened to a publication together with what that means for issues. A finished issue can only
   * become `rejected`, when the fix it rests on was taken out.
   */
  updatePublication(id: number, changes: Partial<Omit<Publication, 'id'>>, issues: ReadonlyMap<string, { sonarqube?: string; rejectedBecause?: string }> = new Map()): void {
    const current = this.publication(id);
    const next = { ...current, ...changes, ...(changes.step === undefined ? {} : { since: new Date().toISOString() }) };
    this.#save({
      ...this.#state,
      publications: this.#state.publications!.map((other) => (other === current ? next : other)),
      issues: this.#state.issues.map((issue) => {
        const change = issues.get(issue.key);
        if (!change) return issue;
        if (issue.status !== 'accepted' && issue.status !== 'already_fixed') throw new Error(`Issue ${issue.key} has no accepted fix.`);
        const { sonarqube, rejectedBecause } = change;
        return {
          ...issue,
          ...(sonarqube === undefined ? {} : { sonarqube }),
          ...(rejectedBecause === undefined ? {} : { status: 'rejected' as const, reason: rejectedBecause }),
        };
      }),
    });
  }

  recordRestart(): void {
    this.#save({ ...this.#state, restarts: this.#state.restarts + 1 });
  }

  complete(): void {
    this.#save({ ...this.#state, status: 'completed' });
  }

  /** Memory changes only after the write succeeds. */
  #save(state: RunState): void {
    writeJsonAtomic(this.#path, state);
    this.#state = state;
  }
}
