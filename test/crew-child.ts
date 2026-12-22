// Runs the crew with fake agents, for tests that need a real process to kill.
import { runCrew } from '../src/crew.ts';
import { fakeAgents } from './fakes.ts';

const [runsDir, ledger, hangAt, watchMs = '0'] = process.argv.slice(2);
if (!runsDir || !ledger) throw new Error('Usage: crew-child.ts <runsDir> <ledger> [hangAt] [watchMs]');

await runCrew({ runsDir, agents: fakeAgents({ ledger, hangAt }), heartbeatMs: 20, watchMs: Number(watchMs), rescanMs: 200 });
