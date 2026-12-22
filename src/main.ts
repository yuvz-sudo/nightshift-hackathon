import { join } from 'node:path';
import { unimplementedAgents } from './agents.ts';
import { plannerConfig } from './config.ts';
import { runCrew } from './crew.ts';
import { createPlanner } from './planner.ts';

try {
  const agents = { ...unimplementedAgents, planner: createPlanner(plannerConfig()) };
  const runDir = await runCrew({ runsDir: join(import.meta.dirname, '..', 'runs'), agents });
  console.log(`Run completed: ${runDir}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
