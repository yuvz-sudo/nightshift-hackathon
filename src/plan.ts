// Prints what the planner would queue and skip. Starts no run and writes no files.
import { plannerConfig } from './config.ts';
import { createPlanner, oneLine } from './planner.ts';
import type { Issue } from './state.ts';

function describe(issue: Issue): string {
  const line = issue.startLine === undefined ? '' : `:${issue.startLine}`;
  return oneLine(`${issue.key}  ${issue.severity} ${issue.type}  ${issue.rule}  [${issue.target}] ${issue.file}${line}  ${issue.message}`, 400);
}

try {
  const planner = createPlanner(plannerConfig());
  const { queue, skipped } = await planner.plan((event, details) => console.error(JSON.stringify({ event, ...details })));
  console.log(`Found ${queue.length + skipped.length}, queued ${queue.length}, skipped ${skipped.length}.`);
  console.log('\nQueue:');
  queue.forEach((issue, index) => console.log(`${index + 1}. ${describe(issue)}`));
  console.log('\nSkipped:');
  for (const issue of skipped) console.log(`- ${describe(issue)}\n  Reason: ${issue.reason}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
