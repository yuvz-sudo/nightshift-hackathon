import { appendFileSync, readFileSync } from 'node:fs';

export type LogEvent = (event: string, details?: Record<string, unknown>) => void;

export const HEARTBEAT_MS = 5 * 60 * 1000;

/** Append-only JSON lines. Existing bytes are never rewritten. */
export class EventLog {
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
    // A kill can leave half a line. Start on a fresh line so the next event stays readable.
    let existing = '';
    try {
      existing = readFileSync(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (existing !== '' && !existing.endsWith('\n')) appendFileSync(path, '\n');
  }

  write(event: string, details: Record<string, unknown> = {}): void {
    appendFileSync(this.#path, `${JSON.stringify({ ...details, time: new Date().toISOString(), event })}\n`);
  }

  /** `details` is asked at every beat. Returns a function that stops the heartbeat. */
  startHeartbeat(intervalMs: number = HEARTBEAT_MS, details: () => Record<string, unknown> = () => ({})): () => void {
    const timer = setInterval(() => this.write('heartbeat', details()), intervalMs);
    return () => clearInterval(timer);
  }
}
