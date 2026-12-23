// Where the time of a run went, read from its event log alone.
import { readFileSync } from 'node:fs';
import { HEARTBEAT_MS } from './events.ts';

export type LoggedEvent = { readonly event: string; readonly time: string } & Readonly<Record<string, unknown>>;

/** Every readable line. A crash can leave half a line, which is counted but not guessed at. */
export function readEvents(path: string): { events: LoggedEvent[]; unreadable: number } {
  const events: LoggedEvent[] = [];
  let unreadable = 0;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (line === '') continue;
    try {
      const value = JSON.parse(line) as LoggedEvent;
      if (typeof value.event !== 'string' || Number.isNaN(Date.parse(value.time))) throw new Error('Not an event.');
      events.push(value);
    } catch {
      unreadable++;
    }
  }
  return { events, unreadable };
}

export interface Timeline {
  readonly workingMs: number;
  /** On duty with an empty queue, the scans of SonarQube included. */
  readonly watchingMs: number;
  /** Waiting for a usage limit, a lost connection or SonarQube. */
  readonly waitingMs: number;
  /** The crew was not running, or its computer slept. */
  readonly downMs: number;
}

/** A living crew logs a heartbeat well within this time. */
const LONGEST_SILENCE_MS = 2 * HEARTBEAT_MS;

const WAITING = new Set(['issue.waiting', 'sonar.waiting', 'github.waiting', 'publish.waiting']);

/** Gives every moment between two events to exactly one kind, so the four add up to the whole run. */
export function measure(events: readonly LoggedEvent[]): Timeline {
  const total = { workingMs: 0, watchingMs: 0, waitingMs: 0, downMs: 0 };
  let watching = false;
  let waitsUntil = 0;
  for (const [index, { event, time, delayMs }] of events.entries()) {
    const start = Date.parse(time);
    if (event === 'watch.started') watching = true;
    if (event === 'watch.ended' || event === 'run.restarted') watching = false;
    if (event === 'run.restarted') waitsUntil = 0;
    if (WAITING.has(event) && typeof delayMs === 'number') waitsUntil = start + delayMs;

    const next = events[index + 1];
    if (!next) break;
    const length = Math.max(0, Date.parse(next.time) - start);
    if (next.event === 'run.restarted' || length > LONGEST_SILENCE_MS) total.downMs += length;
    else if (watching) total.watchingMs += length;
    else {
      const waited = Math.min(length, Math.max(0, waitsUntil - start));
      total.waitingMs += waited;
      total.workingMs += length - waited;
    }
  }
  return total;
}
