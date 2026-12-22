import type { Issue, IssueRecord, RunState } from './state.ts';

export interface Planner {
  /** The ordered queue for a new run. */
  plan(): Promise<readonly Issue[]>;
}

export interface Fixer {
  /** Discards whatever an interrupted attempt left behind. Called before the issue is fixed again. */
  recreateWorktree(issue: IssueRecord): Promise<void>;
  fix(issue: IssueRecord): Promise<void>;
}

export interface Verdict {
  readonly accepted: boolean;
  readonly reason?: string;
}

export interface Verifier {
  /** Must be safe to repeat: an interrupted verification runs again. */
  verify(issue: IssueRecord): Promise<Verdict>;
}

export interface Reporter {
  /** Must be safe to repeat: an interrupted report is written again. */
  report(state: Readonly<RunState>): Promise<void>;
}

export interface Agents {
  readonly planner: Planner;
  readonly fixer: Fixer;
  readonly verifier: Verifier;
  readonly reporter: Reporter;
}

function notImplemented(agent: string, milestone: number): () => Promise<never> {
  return () => Promise.reject(new Error(`The ${agent} is not implemented until milestone ${milestone}.`));
}

/** What `npm start` runs until the real agents exist. */
export const unimplementedAgents: Agents = {
  planner: { plan: notImplemented('planner', 2) },
  fixer: { recreateWorktree: notImplemented('fixer', 3), fix: notImplemented('fixer', 3) },
  verifier: { verify: notImplemented('verifier', 3) },
  reporter: { report: notImplemented('reporter', 4) },
};
