import type { LogEvent } from './events.ts';
import type { Cover, Issue, IssueRecord, Phase, PossibleBug, RunState, SkippedIssue, StateStore, TestProof, TestScan, UncoveredCode } from './state.ts';

export interface Plan {
  /** In the order they should be fixed. */
  readonly queue: readonly Issue[];
  readonly skipped: readonly SkippedIssue[];
}

export interface Planner {
  /**
   * Plans the open issues whose keys are not in `seen`. `queued` is how many the run has queued before.
   * `log` records waits, retries and fallbacks.
   */
  plan(log: LogEvent, known?: { readonly seen: ReadonlySet<string>; readonly queued: number }): Promise<Plan>;
}

export interface TestPlanner {
  /** Looks for untested code. Changes nothing itself. */
  next(state: Readonly<RunState>, log: LogEvent): Promise<TestScan>;
}

/** What a step may record about the issue it works on. */
export interface IssueContext {
  /** When waiting for a lost connection has to stop, in milliseconds since 1970. */
  readonly deadline?: number;
  readonly log: LogEvent;
  addTime(phase: Phase, ms: number): void;
}

/** `fixed` only means there is a diff to judge. */
export type FixOutcome =
  | { readonly fixed: true }
  /** With `coveredBy`, there was nothing left to fix. */
  | { readonly fixed: false; readonly reason: string; readonly coveredBy?: Cover };

export interface Fixer {
  /** Discards whatever an interrupted attempt left behind. Called before the issue is fixed again. */
  recreateWorktree(issue: IssueRecord): Promise<void>;
  fix(issue: IssueRecord, context: IssueContext): Promise<FixOutcome>;
}

export interface Verdict {
  readonly accepted: boolean;
  readonly reason?: string;
  /** Another attempt cannot change a rejection. */
  readonly final?: boolean;
  readonly commit?: string;
  readonly sonarqube?: string;
  readonly evidence?: string;
  readonly uncovered?: UncoveredCode;
  readonly proof?: TestProof;
  readonly possibleBug?: PossibleBug;
}

export interface Verifier {
  /** Called before every step on a target. Cheap once done. When it throws, the target is skipped. */
  prepareTarget(projectKey: string, log: LogEvent): Promise<void>;
  /** Must be safe to repeat: an interrupted verification runs again. */
  verify(issue: IssueRecord, context: IssueContext): Promise<Verdict>;
}

export type TakeOutResult = { readonly head: string; readonly problem?: undefined } | { readonly problem: string };

/** The verifier's part in publishing: undoing accepted fixes that SonarQube did not pass. */
export interface FixRemover {
  /** Undoes the fixes of these issues in one commit on top of `head`, once the checks pass. Safe to repeat. */
  takeOut(projectKey: string, head: string, keys: readonly string[], log: LogEvent): Promise<TakeOutResult>;
}

export interface Publisher {
  /**
   * Goes on with what a restart interrupted, then publishes what is due. Problems are saved in the state, not thrown.
   * With `final`, nothing more is to come, so a small group of tests is due as well.
   */
  publishDue(store: StateStore, log: LogEvent, options?: { readonly final?: boolean }): Promise<void>;
}

export interface Reporter {
  /** Must be safe to repeat: an interrupted report is written again. */
  report(state: Readonly<RunState>, log: LogEvent): Promise<void>;
}

export interface Agents {
  readonly planner: Planner;
  /** Without it, no tests are written. */
  readonly testPlanner?: TestPlanner;
  readonly fixer: Fixer;
  readonly verifier: Verifier;
  /** Without it, fixes stay on the local branch. */
  readonly publisher?: Publisher;
  readonly reporter: Reporter;
}
