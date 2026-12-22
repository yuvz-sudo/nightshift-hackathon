import type { LogEvent } from './events.ts';
import type { Issue, IssueRecord, Phase, RunState, SkippedIssue } from './state.ts';

export interface Plan {
  /** In the order they should be fixed. */
  readonly queue: readonly Issue[];
  readonly skipped: readonly SkippedIssue[];
}

export interface Planner {
  /** The plan for a new run. `log` records waits, retries and fallbacks. */
  plan(log: LogEvent): Promise<Plan>;
}

/** What a step may record about the issue it works on. */
export interface IssueContext {
  readonly log: LogEvent;
  addTime(phase: Phase, ms: number): void;
}

/** `fixed` only means there is a diff to judge. */
export type FixOutcome = { readonly fixed: true } | { readonly fixed: false; readonly reason: string };

export interface Fixer {
  /** Discards whatever an interrupted attempt left behind. Called before the issue is fixed again. */
  recreateWorktree(issue: IssueRecord): Promise<void>;
  fix(issue: IssueRecord, context: IssueContext): Promise<FixOutcome>;
}

export interface Verdict {
  readonly accepted: boolean;
  readonly reason?: string;
  readonly commit?: string;
  readonly sonarqube?: string;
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

/** Lets a run complete until the real reporter exists. It writes no report and says so in the log. */
export const missingReporter: Reporter = {
  report(_state, log) {
    log('report.skipped', { reason: 'The reporter is not implemented until milestone 4.' });
    return Promise.resolve();
  },
};
