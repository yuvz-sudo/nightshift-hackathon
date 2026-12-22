import { closeSync, fsyncSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export type IssueStatus = 'queued' | 'fixing' | 'verifying' | 'accepted' | 'rejected';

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
  readonly severity: string;
  readonly type: string;
  readonly effortMinutes?: number;
}

export interface SkippedIssue extends Issue {
  readonly reason: string;
}

export interface IssueRecord extends Issue {
  status: IssueStatus;
  reason?: string;
}

export interface RunState {
  status: 'running' | 'completed';
  planned: boolean;
  restarts: number;
  issues: IssueRecord[];
  skipped: SkippedIssue[];
}

const MOVES: Record<IssueStatus, readonly IssueStatus[]> = {
  queued: ['fixing'],
  fixing: ['verifying'],
  verifying: ['accepted', 'rejected'],
  accepted: [],
  rejected: [],
};

export function isFinished(issue: IssueRecord): boolean {
  return MOVES[issue.status].length === 0;
}

/** Writes to a temp file, then renames, so a reader sees the old content or the new, never part of one. */
export function writeJsonAtomic(path: string, value: unknown): void {
  const temp = `${path}.tmp`;
  const file = openSync(temp, 'w');
  try {
    writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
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

  static create(runDir: string): StateStore {
    const store = new StateStore(StateStore.path(runDir), {
      status: 'running',
      planned: false,
      restarts: 0,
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
      issues: issues.map((issue) => ({ ...issue, status: 'queued' })),
      skipped: [...skipped],
    });
  }

  move(key: string, to: IssueStatus, reason?: string): void {
    const issue = this.#state.issues.find((candidate) => candidate.key === key);
    if (!issue) throw new Error(`Unknown issue ${key}.`);
    if (!MOVES[issue.status].includes(to)) {
      throw new Error(`Issue ${key} cannot move from ${issue.status} to ${to}.`);
    }
    const next: IssueRecord = { ...issue, status: to, ...(reason === undefined ? {} : { reason }) };
    this.#save({ ...this.#state, issues: this.#state.issues.map((other) => (other === issue ? next : other)) });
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
