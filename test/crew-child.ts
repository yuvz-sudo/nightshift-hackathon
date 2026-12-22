// Runs the crew with fake agents, for tests that need a real process to kill.
import { runCrew } from '../src/crew.ts';
import { fakeAgents } from './fakes.ts';

const [runsDir, ledger, hangAt] = process.argv.slice(2);
if (!runsDir || !ledger) throw new Error('Usage: crew-child.ts <runsDir> <ledger> [hangAt]');

await runCrew({ runsDir, agents: fakeAgents({ ledger, hangAt }), heartbeatMs: 20 });
