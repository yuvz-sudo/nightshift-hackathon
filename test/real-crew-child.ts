// Runs the real fixer and verifier with a stand-in for Tirion, for tests that kill the crew.
// It reads its setup from standard input, so no path comes from the command line.
import { writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { json } from 'node:stream/consumers';
import { runCrew } from '../src/crew.ts';
import type { Issue } from '../src/state.ts';
import type { Target } from '../src/targets.ts';
import { fakeAgents } from './fakes.ts';
import { realAgents } from './real-agents.ts';

export interface ChildSetup {
  readonly control: string;
  readonly runsDir: string;
  readonly targets: readonly Target[];
  readonly issues: readonly Issue[];
  readonly modelUrl: string;
  /** With it, accepted fixes are published to the fake GitHub. */
  readonly sonarUrl?: string;
  readonly analysisLimitMs?: number;
  /** Has tests written. With numbers, also for code that no fix needs. */
  readonly tests?: true | Readonly<Record<string, number>>;
}

if (import.meta.main) {
  const setup = (await json(process.stdin)) as ChildSetup;
  const { control, runsDir, issues } = setup;
  await runCrew({
    runsDir,
    agents: (runDir) => {
      const agents = { ...fakeAgents({ ledger: join(control, 'ledger'), issues }), ...realAgents(runDir, setup) };
      return {
        ...agents,
        verifier: {
          ...agents.verifier,
          async verify(issue, context) {
            const verdict = await agents.verifier.verify(issue, context);
            if (existsSync(join(control, 'hang-after-commit'))) {
              writeFileSync(join(control, 'reached'), '');
              await new Promise(() => setInterval(() => {}, 1000));
            }
            return verdict;
          },
        },
      };
    },
  });
}
