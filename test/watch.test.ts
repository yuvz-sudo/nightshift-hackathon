import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Planner } from '../src/agents.ts';
import { watchMs } from '../src/config.ts';
import { runCrew } from '../src/crew.ts';
import { StateStore } from '../src/state.ts';
import { measure, readEvents } from '../src/timeline.ts';
import type { FakeCrewSetup } from './crew-child.ts';
import { fakeAgents, fakeIssue, readLedger } from './fakes.ts';

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'nightshift-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { runsDir: join(root, 'runs'), ledger: join(root, 'ledger') };
}

const eventsOf = (runDir: string) => readEvents(join(runDir, 'events.jsonl')).events;
const names = (runDir: string) => eventsOf(runDir).map((event) => event.event);

test('without watch hours the run ends with the queue', async (t) => {
  const { runsDir, ledger } = workspace(t);
  const runDir = await runCrew({ runsDir, agents: fakeAgents({ ledger }) });
  assert.ok(!names(runDir).some((name) => name.startsWith('watch.')));
});

test('while watching, new issues are worked on once and a failed scan does not end the run', async (t) => {
  const { runsDir, ledger } = workspace(t);
  let scans = 0;
  const seenAtScan: string[][] = [];
  const planner: Planner = {
    plan: (_log, known) => {
      scans++;
      if (known) seenAtScan.push([...known.seen]);
      if (scans === 2) return Promise.reject(new Error('SonarQube is away.'));
      const queue = scans < 3 ? [fakeIssue('A')] : [fakeIssue('A'), fakeIssue('B')];
      return Promise.resolve({ queue, skipped: [] });
    },
  };
  const runDir = await runCrew({ runsDir, agents: { ...fakeAgents({ ledger }), planner }, watchMs: 1500, rescanMs: 100, heartbeatMs: 20 });
  assert.deepEqual(readLedger(ledger), ['fix:A', 'verify:A', 'fix:B', 'verify:B', 'report']);
  assert.deepEqual(seenAtScan[0], ['A']);
  assert.ok(scans > 3);

  const events = eventsOf(runDir);
  const watches = events.filter((event) => /^watch\.(?:started|ended|scan_failed)$/.test(event.event)).map((event) => event.reason ?? event.event);
  assert.deepEqual(watches, ['watch.started', 'watch.scan_failed', 'new issues', 'watch.started', 'the watch is over']);
  const { watchUntil } = StateStore.load(runDir)!.state;
  assert.ok(Date.parse(events.at(-1)!.time) >= Date.parse(watchUntil!), 'the crew stays for the whole watch');

  // Each heartbeat says what the crew was doing.
  let watching = false;
  for (const { event, mode } of events) {
    if (event === 'watch.started') watching = true;
    if (event === 'watch.ended') watching = false;
    if (event === 'heartbeat') assert.equal(mode, watching ? 'watching' : 'working');
  }
  assert.ok(events.some((event) => event.event === 'heartbeat' && event.mode === 'watching'));
});

test('killed while watching: the restart watches on until the same end and repeats nothing', async (t) => {
  const { runsDir, ledger } = workspace(t);
  const start = (watch: number) => {
    const child = spawn(process.execPath, [join(import.meta.dirname, 'crew-child.ts')], { stdio: ['pipe', 'ignore', 'inherit'] });
    child.stdin.end(JSON.stringify({ runsDir, ledger, watchMs: watch } satisfies FakeCrewSetup));
    t.after(() => child.kill('SIGKILL'));
    return { child, exited: once(child, 'exit') };
  };
  const first = start(5000);
  const onlyRun = () => (existsSync(runsDir) ? readdirSync(runsDir).find((name) => name !== 'crew.lock') : undefined);
  const isWatching = () => {
    const name = onlyRun();
    return name !== undefined && existsSync(join(runsDir, name, 'events.jsonl')) && names(join(runsDir, name)).includes('watch.scanned');
  };
  for (const deadline = Date.now() + 20_000; !isWatching(); await sleep(20)) assert.ok(Date.now() < deadline, 'never watched');
  first.child.kill('SIGKILL');
  await first.exited;
  const runDir = join(runsDir, onlyRun()!);
  const { watchUntil } = StateStore.load(runDir)!.state;

  // Another setting on restart must not move the end.
  const second = start(600_000);
  await second.exited;
  assert.equal(second.child.exitCode, 0);
  const { state } = StateStore.load(runDir)!;
  assert.equal(state.watchUntil, watchUntil);
  assert.equal(state.status, 'completed');
  assert.equal(state.restarts, 1);
  const events = eventsOf(runDir);
  assert.ok(Date.parse(events.at(-1)!.time) >= Date.parse(watchUntil!));
  assert.equal(events.filter((event) => event.event === 'watch.started').length, 2);
  assert.deepEqual(readLedger(ledger).filter((entry) => entry !== 'plan'), [
    'fix:ISSUE-1', 'verify:ISSUE-1', 'fix:ISSUE-2', 'verify:ISSUE-2', 'fix:ISSUE-3', 'verify:ISSUE-3', 'report',
  ]);
});

test('every moment of a run is working, watching, waiting or down', () => {
  const at = (seconds: number, event: string, details: object = {}) => ({ time: new Date(seconds * 1000).toISOString(), event, ...details });
  const time = measure([
    at(0, 'run.started'),
    at(10, 'issue.waiting', { delayMs: 30_000 }),
    at(20, 'heartbeat'),
    at(50, 'watch.started'),
    at(110, 'heartbeat'),
    at(200, 'run.restarted'),
    at(201, 'watch.started'),
    at(211, 'watch.ended'),
    at(5000, 'heartbeat'), // Silent for far longer than a heartbeat: the computer slept.
    at(5004, 'step.started'),
  ]);
  assert.deepEqual(time, { workingMs: 25_000, waitingMs: 30_000, watchingMs: 70_000, downMs: 4_879_000 });
});

test('CREW_WATCH_HOURS is checked', () => {
  assert.equal(watchMs({}), 0);
  assert.equal(watchMs({ CREW_WATCH_HOURS: '6.5' }), 6.5 * 3_600_000);
  for (const value of ['-1', 'six', '1000']) assert.throws(() => watchMs({ CREW_WATCH_HOURS: value }), /CREW_WATCH_HOURS/);
});
