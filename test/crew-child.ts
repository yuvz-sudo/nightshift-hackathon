// Runs the crew with fake agents, for tests that need a real process to kill.
// It reads its setup from standard input, so no path comes from the command line.
import { json } from 'node:stream/consumers';
import { runCrew } from '../src/crew.ts';
import { fakeAgents } from './fakes.ts';

export interface FakeCrewSetup {
  readonly runsDir: string;
  readonly ledger: string;
  readonly hangAt?: string;
  readonly watchMs?: number;
}

if (import.meta.main) {
  const { runsDir, ledger, hangAt, watchMs = 0 } = (await json(process.stdin)) as FakeCrewSetup;
  await runCrew({ runsDir, agents: fakeAgents({ ledger, hangAt }), heartbeatMs: 20, watchMs, rescanMs: 200 });
}
