import { join } from 'node:path';
import { LocalSandbox } from '@future-agi/omega-core';

export const GUARD_PATH = join(import.meta.dirname, 'guard.ts');

export interface CommandOptions {
  /** With `confined`, the only folder the command may write to besides its own temp folder. */
  readonly root: string;
  readonly cwd: string;
  readonly command: readonly string[];
  readonly timeoutMs: number;
  /** Lets the operating system refuse writes outside `root` and every network connection. */
  readonly confined: boolean;
  /** Added to the few variables every command gets. */
  readonly env?: Readonly<Record<string, string>>;
}

export interface CommandResult {
  readonly exitCode: number;
  readonly timedOut: boolean;
  /** Standard output, then standard error. */
  readonly output: string;
  readonly durationMs: number;
}

/** Runs a target's own command. It sees PATH, HOME, a temp folder and CI, and none of the crew's variables. */
export async function runCommand({ root, cwd, command, timeoutMs, confined, env = {} }: CommandOptions): Promise<CommandResult> {
  const sandbox = new LocalSandbox({ mode: 'local', root, ...(confined ? { confineShell: 'required', network: 'none' } : {}) });
  const started = performance.now();
  try {
    const result = await sandbox.run({
      command: process.execPath,
      args: [GUARD_PATH, ...command],
      cwd,
      timeoutMs,
      env: { ...env, CI: '1' },
    });
    return {
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      output: `${result.stdout}\n${result.stderr}`.trim(),
      durationMs: Math.round(performance.now() - started),
    };
  } finally {
    await sandbox.dispose();
  }
}
