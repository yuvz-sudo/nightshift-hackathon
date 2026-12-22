// Usage: guard.ts <command> [args...]
// Runs one command in its own process group and makes sure nothing of it outlives the run: the whole
// group is killed when the command ends, when the guard is told to stop, and when the crew dies.
import { spawn } from 'node:child_process';
import { constants } from 'node:os';

/** How often the guard looks whether the crew is still there. A restarted crew waits longer than this. */
const PARENT_CHECK_MS = 200;
/** Omega kills the guard itself 1.5 seconds after asking it to stop, so this must be shorter. */
const STOP_GRACE_MS = 1000;

const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error('Usage: guard.ts <command> [args...]');

const parent = process.ppid;
const child = spawn(command, args, { stdio: 'inherit', detached: true });

function signalGroup(signal: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    // The group is already gone.
  }
}

setInterval(() => {
  if (process.ppid === parent) return;
  signalGroup('SIGKILL');
  process.exit(1);
}, PARENT_CHECK_MS);

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    signalGroup(signal);
    setTimeout(() => {
      signalGroup('SIGKILL');
      process.exit(128 + constants.signals[signal]);
    }, STOP_GRACE_MS);
  });
}

child.on('error', (error) => {
  console.error(`Could not start ${command}: ${error.message}`);
  process.exit(127);
});
child.on('exit', (code, signal) => {
  signalGroup('SIGKILL');
  process.exit(code ?? 128 + (signal ? constants.signals[signal] : 0));
});
