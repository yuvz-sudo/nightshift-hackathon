// Test doubles only. Nothing under src/ may import this file.
import { appendFileSync, readFileSync } from 'node:fs';
import type { Agents } from '../src/agents.ts';
import type { Issue } from '../src/state.ts';

export function fakeIssue(key: string): Issue {
  return {
    key,
    target: 'fake_project',
    rule: 'typescript:S1',
    message: `Fake ${key}`,
    file: 'src/fake.ts',
    startLine: 1,
    endLine: 1,
    severity: 'MINOR',
    type: 'CODE_SMELL',
    effortMinutes: 5,
  };
}

export const FAKE_ISSUES = ['ISSUE-1', 'ISSUE-2', 'ISSUE-3'].map(fakeIssue);

/** Every fake call is appended to the ledger, which survives a SIGKILL. */
export function readLedger(path: string): string[] {
  try {
    return readFileSync(path, 'utf8').split('\n').filter(Boolean);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

export interface FakeOptions {
  readonly ledger: string;
  /** A ledger entry, such as `fix:ISSUE-2`, after which the call never returns. */
  readonly hangAt?: string | undefined;
  /** A ledger entry after which the call throws. */
  readonly failAt?: string | undefined;
  readonly issues?: readonly Issue[];
}

export function fakeAgents({ ledger, hangAt, failAt, issues = FAKE_ISSUES }: FakeOptions): Agents {
  const record = async (entry: string): Promise<void> => {
    appendFileSync(ledger, `${entry}\n`);
    if (entry === failAt) throw new Error(`Fake failure at ${entry}`);
    if (entry === hangAt) {
      // The timer keeps the process alive until the test kills it.
      await new Promise(() => setInterval(() => {}, 1000));
    }
  };

  return {
    planner: {
      async plan() {
        await record('plan');
        return { queue: issues, skipped: [] };
      },
    },
    fixer: {
      recreateWorktree: (issue) => record(`recreate:${issue.key}`),
      async fix(issue) {
        await record(`fix:${issue.key}`);
        return { fixed: true };
      },
    },
    verifier: {
      prepareTarget: () => Promise.resolve(),
      async verify(issue) {
        await record(`verify:${issue.key}`);
        return { accepted: true };
      },
    },
    reporter: {
      report: () => record('report'),
    },
  };
}
