import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { runCrew } from '../src/crew.ts';
import { StateStore, writeJsonAtomic } from '../src/state.ts';
import type { FakeCrewSetup } from './crew-child.ts';
import { fakeAgents, fakeIssue, readLedger } from './fakes.ts';

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'nightshift-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { runsDir: join(root, 'runs'), ledger: join(root, 'ledger') };
}

function onlyRun(runsDir: string): string {
  const runs = readdirSync(runsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  assert.equal(runs.length, 1, 'there must be exactly one run');
  return join(runsDir, runs[0]!.name);
}

function startChild(t: TestContext, setup: FakeCrewSetup) {
  const child = spawn(process.execPath, [join(import.meta.dirname, 'crew-child.ts')], {
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  child.stdin.end(JSON.stringify(setup));
  t.after(() => child.kill('SIGKILL'));
  let stderr = '';
  child.stderr.on('data', (chunk) => (stderr += String(chunk)));
  const exited = once(child, 'exit') as Promise<[code: number | null, signal: NodeJS.Signals | null]>;
  return { child, exited, stderr: () => stderr };
}

async function waitFor(condition: () => boolean, describe: () => string): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${describe()}`);
    await sleep(20);
  }
}

/** Starts the crew, SIGKILLs it once it hangs at `hangAt`, then starts it again and lets it finish. */
async function killAndRestart(t: TestContext, hangAt: string, statusAtKill: string) {
  const { runsDir, ledger } = workspace(t);

  const first = startChild(t, { runsDir, ledger, hangAt });
  await waitFor(() => readLedger(ledger).includes(hangAt), () => `never reached ${hangAt}. ${first.stderr()}`);
  // Wait for a heartbeat too, so the log shows the process was alive while it was stuck.
  const eventsPath = () => join(onlyRun(runsDir), 'events.jsonl');
  await waitFor(() => readFileSync(eventsPath(), 'utf8').includes('"heartbeat"'), () => 'no heartbeat');
  first.child.kill('SIGKILL');
  const [, signal] = await first.exited;
  assert.equal(signal, 'SIGKILL');

  const runDir = onlyRun(runsDir);
  const atKill = StateStore.load(runDir)!.state;
  assert.deepEqual(atKill.issues.map((issue) => issue.status), ['accepted', statusAtKill, 'queued']);
  assert.ok(existsSync(join(runDir, 'checkpoint.json')));
  const logAtKill = readFileSync(eventsPath(), 'utf8');

  const second = startChild(t, { runsDir, ledger });
  const [code] = await second.exited;
  assert.equal(code, 0, second.stderr());

  assert.equal(onlyRun(runsDir), runDir, 'the restart must continue the same run');
  const state = StateStore.load(runDir)!.state;
  assert.equal(state.status, 'completed');
  assert.equal(state.restarts, 1);
  assert.deepEqual(state.issues.map((issue) => issue.status), ['accepted', 'accepted', 'accepted']);

  const log = readFileSync(eventsPath(), 'utf8');
  assert.ok(log.startsWith(logAtKill), 'the restart must only append to the log');
  const events = log.trim().split('\n').map((line) => JSON.parse(line) as { event: string; time: string });
  assert.ok(events.every((event) => !Number.isNaN(Date.parse(event.time))));
  assert.ok(events.some((event) => event.event === 'run.restarted'));
  assert.equal(events.at(-1)!.event, 'run.completed');

  return readLedger(ledger);
}

test('killed while fixing: the issue gets a new worktree and finished issues do not run again', async (t) => {
  const ledger = await killAndRestart(t, 'fix:ISSUE-2', 'fixing');
  assert.deepEqual(ledger, [
    'plan',
    'fix:ISSUE-1', 'verify:ISSUE-1',
    'fix:ISSUE-2',
    // restart
    'recreate:ISSUE-2', 'fix:ISSUE-2', 'verify:ISSUE-2',
    'fix:ISSUE-3', 'verify:ISSUE-3',
    'report',
  ]);
});

test('killed while verifying: the issue is only verified again', async (t) => {
  const ledger = await killAndRestart(t, 'verify:ISSUE-2', 'verifying');
  assert.deepEqual(ledger, [
    'plan',
    'fix:ISSUE-1', 'verify:ISSUE-1',
    'fix:ISSUE-2', 'verify:ISSUE-2',
    // restart
    'verify:ISSUE-2',
    'fix:ISSUE-3', 'verify:ISSUE-3',
    'report',
  ]);
});

test('a failed step leaves the run unfinished, and the next start resumes it', async (t) => {
  const { runsDir, ledger } = workspace(t);
  await assert.rejects(runCrew({ runsDir, agents: fakeAgents({ ledger, failAt: 'report' }) }), /Fake failure/);
  assert.equal(StateStore.load(onlyRun(runsDir))!.state.status, 'running');

  await runCrew({ runsDir, agents: fakeAgents({ ledger }) });
  assert.equal(StateStore.load(onlyRun(runsDir))!.state.status, 'completed');
  assert.equal(readLedger(ledger).filter((entry) => entry === 'fix:ISSUE-1').length, 1);
  assert.equal(readLedger(ledger).filter((entry) => entry === 'report').length, 2);
});

test('a fixer that crashes costs only its own issue', async (t) => {
  const { runsDir, ledger } = workspace(t);
  const runDir = await runCrew({ runsDir, agents: fakeAgents({ ledger, failAt: 'fix:ISSUE-2' }) });
  const { issues } = StateStore.load(runDir)!.state;
  assert.deepEqual(issues.map((issue) => issue.status), ['accepted', 'rejected', 'accepted']);
  assert.match(issues[1]!.reason!, /Fake failure at fix:ISSUE-2/);
});

test('stopped after the last step but before the run is marked completed: the restart only completes it', async (t) => {
  const { runsDir, ledger } = workspace(t);
  const runDir = await runCrew({ runsDir, agents: fakeAgents({ ledger }) });
  const before = readLedger(ledger);
  // The state a kill at that moment leaves on disk.
  writeJsonAtomic(StateStore.path(runDir), { ...StateStore.load(runDir)!.state, status: 'running' });

  assert.equal(await runCrew({ runsDir, agents: fakeAgents({ ledger }) }), runDir);
  assert.equal(StateStore.load(runDir)!.state.status, 'completed');
  assert.deepEqual(readLedger(ledger).filter((entry) => entry !== 'report'), before.filter((entry) => entry !== 'report'));
});

for (const count of [0, 40]) {
  test(`a queue of ${count} issues runs to the end`, async (t) => {
    const { runsDir, ledger } = workspace(t);
    const issues = Array.from({ length: count }, (_, index) => fakeIssue(`ISSUE-${index}`));
    await runCrew({ runsDir, agents: fakeAgents({ ledger, issues }) });
    assert.deepEqual(readLedger(ledger), [
      'plan',
      ...issues.flatMap(({ key }) => [`fix:${key}`, `verify:${key}`]),
      'report',
    ]);
  });
}

test('a completed run is left alone and the next start begins a new one', async (t) => {
  const { runsDir, ledger } = workspace(t);
  const first = await runCrew({ runsDir, agents: fakeAgents({ ledger }) });
  await sleep(5); // run directories are named by start time, to the millisecond
  const second = await runCrew({ runsDir, agents: fakeAgents({ ledger }) });
  assert.notEqual(first, second);
  assert.equal(readLedger(ledger).filter((entry) => entry === 'plan').length, 2);
});
