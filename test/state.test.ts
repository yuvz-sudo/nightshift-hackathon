import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { EventLog } from '../src/events.ts';
import { acquireLock } from '../src/lock.ts';
import { StateStore } from '../src/state.ts';
import { fakeIssue } from './fakes.ts';

function directory(t: TestContext): string {
  const path = mkdtempSync(join(tmpdir(), 'nightshift-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

const issue = fakeIssue('ISSUE-1');

test('every move is on disk as soon as it is made', (t) => {
  const dir = directory(t);
  const store = StateStore.create(dir);
  store.setQueue([issue]);
  for (const status of ['fixing', 'verifying', 'rejected'] as const) {
    store.move(issue.key, status, status === 'rejected' ? { reason: 'tests failed' } : {});
    assert.equal(StateStore.load(dir)!.state.issues[0]!.status, status);
  }
  assert.equal(StateStore.load(dir)!.state.issues[0]!.reason, 'tests failed');
});

test('illegal moves and a second plan are refused', (t) => {
  const store = StateStore.create(directory(t));
  store.setQueue([issue]);
  assert.throws(() => store.move(issue.key, 'accepted'), /cannot move from queued to accepted/);
  assert.throws(() => store.move('missing', 'fixing'), /Unknown issue/);
  assert.throws(() => store.setQueue([issue]), /already planned/);
  assert.equal(store.state.issues[0]!.status, 'queued');
});

test('an issue can go back to fixing once, and its attempts are saved', (t) => {
  const dir = directory(t);
  const store = StateStore.create(dir);
  store.setQueue([issue]);
  store.move(issue.key, 'fixing');
  store.move(issue.key, 'verifying');
  store.move(issue.key, 'fixing', { reason: 'tests failed' });
  store.move(issue.key, 'verifying');
  assert.throws(() => store.move(issue.key, 'fixing'), /used its 2 attempts/);
  assert.equal(StateStore.load(dir)!.issue(issue.key).attempts, 2);
  store.move(issue.key, 'accepted');
  assert.equal(store.issue(issue.key).reason, undefined);
});

test('skipping a target takes only its unfinished issues out of the queue', (t) => {
  const store = StateStore.create(directory(t));
  store.setQueue([issue, fakeIssue('ISSUE-2'), { ...fakeIssue('ISSUE-3'), target: 'other' }]);
  store.move(issue.key, 'fixing');
  store.move(issue.key, 'rejected');
  assert.deepEqual(store.skipTarget('fake_project', 'no baseline'), ['ISSUE-2']);
  assert.deepEqual(store.state.issues.map(({ key }) => key), ['ISSUE-1', 'ISSUE-3']);
  assert.equal(store.state.skipped[0]!.reason, 'no baseline');
});

test('duplicate issue keys are refused', (t) => {
  const store = StateStore.create(directory(t));
  assert.throws(() => store.setQueue([issue, issue]), /duplicate/);
  assert.throws(() => store.setQueue([issue], [{ ...issue, reason: 'risky' }]), /duplicate/);
  assert.equal(store.state.planned, false);
});

test('a half-written event line is kept and the next event starts on a new line', (t) => {
  const path = join(directory(t), 'events.jsonl');
  writeFileSync(path, '{"event":"torn');
  new EventLog(path).write('run.restarted');
  const [torn, next] = readFileSync(path, 'utf8').split('\n');
  assert.equal(torn, '{"event":"torn');
  assert.equal((JSON.parse(next!) as { event: string }).event, 'run.restarted');
});

test('the lock refuses a second live owner and replaces a dead one', (t) => {
  const path = join(directory(t), 'crew.lock');
  const release = acquireLock(path);
  assert.throws(() => acquireLock(path), /Another crew is running/);
  release();

  const dead = spawnSync(process.execPath, ['-e', '']).pid;
  writeFileSync(path, String(dead));
  acquireLock(path)();
});
