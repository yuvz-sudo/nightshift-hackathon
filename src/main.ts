import { join } from 'node:path';
import { unimplementedAgents } from './agents.ts';
import { runCrew } from './crew.ts';

try {
  const runDir = await runCrew({ runsDir: join(import.meta.dirname, '..', 'runs'), agents: unimplementedAgents });
  console.log(`Run completed: ${runDir}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
