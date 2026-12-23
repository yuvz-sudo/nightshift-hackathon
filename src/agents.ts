import type { LogEvent } from './events.ts';
import type { Cover, Issue, IssueRecord, Phase, RunState, SkippedIssue } from './state.ts';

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

/** What a step may record about the issue it works on. */
export interface IssueContext {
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
}

export interface Verifier {
  /** Called before every step on a target. Cheap once done. When it throws, the target is skipped. */
  prepareTarget(projectKey: string, log: LogEvent): Promise<void>;
  /** Must be safe to repeat: an interrupted verification runs again. */
  verify(issue: IssueRecord, context: IssueContext): Promise<Verdict>;
}

export interface Reporter {
  /** Must be safe to repeat: an interrupted report is written again. */
  report(state: Readonly<RunState>, log: LogEvent): Promise<void>;
}

export interface Agents {
  readonly planner: Planner;
  readonly fixer: Fixer;
  readonly verifier: Verifier;
  readonly reporter: Reporter;
}
