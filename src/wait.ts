import { setTimeout as sleep } from 'node:timers/promises';
import type { IssueContext } from './agents.ts';

/** For usage limits and lost connections. The last delay repeats for as long as the problem lasts. */
export const OUTAGE_DELAYS_MS: readonly number[] = [30_000, 60_000, 120_000, 240_000, 480_000, 900_000];

/** The connection did not come back before the run had to stop working. That says nothing about the issue. */
export class OutOfTimeError extends Error {}

/** `waits` is how often the same call has already waited. */
export async function waitForRecovery(issue: string, problem: string, waits: number, delaysMs: readonly number[], context: IssueContext): Promise<void> {
  const delayMs = delaysMs[Math.min(waits, delaysMs.length - 1)]!;
  if (context.deadline !== undefined && Date.now() + delayMs > context.deadline) {
    throw new OutOfTimeError(`No time was left to wait for the connection: ${problem}`);
  }
  context.log('issue.waiting', { issue, problem, delayMs });
  const started = performance.now();
  await sleep(delayMs);
  context.addTime('waiting', performance.now() - started);
}
