import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { runCommand } from '../src/commands.ts';
import { reviewerModel } from '../src/config.ts';
import { runCrew } from '../src/crew.ts';
import { findViolation, parseJunit } from '../src/evidence.ts';
import type { FixerConfig } from '../src/fixer.ts';
import { programPath } from '../src/programs.ts';
import { looksLikeSecret, redactSecrets } from '../src/secrets.ts';
import { StateStore, type Issue } from '../src/state.ts';
import type { Target } from '../src/targets.ts';
import { Workspace } from '../src/workspace.ts';
import { FAKE_SECRET, type Behaviour, type Launch } from './fake-tirion.ts';
import { fakeAgents, fakeIssue, readLedger } from './fakes.ts';
import { realAgents } from './real-agents.ts';
import type { ChildSetup } from './real-crew-child.ts';
import { startModel, type ModelInput } from './servers.ts';

// Omega's encryption key goes here, not into the user's home. Child processes inherit it.
const omegaHome = mkdtempSync(join(tmpdir(), 'nightshift-omega-'));
process.env.OMEGA_HOME = omegaHome;
after(() => rmSync(omegaHome, { recursive: true, force: true }));

// Fails when an issue was "fixed" to `broken`. Hangs when the test asks for it.
const CHECK = `import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import './src/a.js';
const control = process.argv[2];
const source = readFileSync('src/a.js', 'utf8');
if (source.includes('good') && existsSync(control + '/hang-check')) {
  writeFileSync(control + '/reached', '');
  setInterval(() => {}, 1000);
} else if (source.includes('broken')) {
  console.log('  ' + '․'.repeat(80));
  console.log('expected good but found broken');
  process.exitCode = 1;
}
`;

function git(repo: string, ...args: string[]): string {
  return execFileSync(programPath('git'), ['-C', repo, ...args], { encoding: 'utf8' }).trim();
}

function createRepo(path: string, files: Record<string, string>): void {
  execFileSync(programPath('git'), ['init', '-q', '-b', 'main', path]);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(path, name, '..'), { recursive: true });
    writeFileSync(join(path, name), content);
  }
  git(path, 'add', '-A');
  git(path, '-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-qm', 'base');
}

const SOURCE = [1, 2, 3].map((n) => `export const value${n} = 'bad ${n}';\n`).join('');
const numberedIssue = (n: number, target = 'one'): Issue => ({
  ...fakeIssue(`ISSUE-${n}`), target, file: 'src/a.js', startLine: n, endLine: n,
});

interface Scenario {
  readonly issues?: readonly Issue[];
  /** By issue number: what each launch of Tirion does. The default is a good fix. */
  readonly script?: Record<number, Behaviour[]>;
  readonly review?: (diff: string, call: number) => unknown;
  readonly fixer?: Partial<FixerConfig>;
  readonly files?: Record<string, string>;
  readonly targets?: (target: Target) => readonly Target[];
}

async function scenario(t: TestContext, options: Scenario = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'nightshift-')));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const control = join(root, 'control');
  mkdirSync(control);
  const script = Object.fromEntries(Object.entries(options.script ?? {}).map(([n, steps]) => [`Fake ISSUE-${n}`, steps]));
  writeFileSync(join(control, 'script.json'), JSON.stringify(script));
  const repo = join(root, 'clone');
  createRepo(repo, { 'src/a.js': SOURCE, 'README.md': 'hello\n', 'check.mjs': CHECK, ...options.files });
  // A hook of the target must never run.
  writeFileSync(join(repo, '.git', 'hooks', 'post-commit'), `#!/bin/sh\ntouch ${control}/hook-ran\n`, { mode: 0o755 });

  const model = await startModel(t, (input: ModelInput, call: number) => {
    const answer = options.review?.((input as unknown as { diff: string }).diff, call) ?? { decision: 'approve', reason: 'It resolves the issue.' };
    return typeof answer === 'object' ? { oldBehaviour: 'Old.', newBehaviour: 'New.', comparison: 'Same.', ...answer } : answer;
  });
  const target: Target = {
    projectKey: 'one',
    clonePath: repo,
    defaultBranch: 'main',
    allowedPaths: ['src/'],
    skipRulePrefixes: [],
    install: [],
    checks: [{ name: 'check', command: ['node', 'check.mjs', control], coverage: { tool: 'v8' } }],
  };
  const setup: ChildSetup = {
    control,
    runsDir: join(root, 'runs'),
    targets: options.targets?.(target) ?? [target],
    issues: options.issues ?? [numberedIssue(1)],
    modelUrl: model.url,
  };

  const inspect = (runDir: string) => {
    const { state } = StateStore.load(runDir)!;
    const branch = `nightshift/${runDir.split('/').at(-1)!}`;
    return {
      runDir,
      state,
      statuses: state.issues.map((issue) => issue.status),
      events: readLedger(join(runDir, 'events.jsonl')).map((line) => JSON.parse(line) as { event: string } & Record<string, unknown>),
      commits: git(repo, 'log', '--format=%s', `main..${branch}`).split('\n').filter(Boolean),
      source: git(repo, 'show', `${branch}:src/a.js`),
      branch,
    };
  };
  return {
    root, repo, control, setup, model, inspect,
    launches: () => readLedger(join(control, 'launches.jsonl')).map((line) => JSON.parse(line) as Launch),
    run: async () =>
      inspect(
        await runCrew({
          runsDir: setup.runsDir,
          agents: (runDir) => ({
            ...fakeAgents({ ledger: join(control, 'ledger'), issues: setup.issues }),
            ...realAgents(runDir, setup, options.fixer),
          }),
        }),
      ),
  };
}

// --- Outcomes

test('accepted fixes become one commit each on the integration branch, and the clone stays as it was', async (t) => {
  const { run, repo, control, launches } = await scenario(t, { issues: [numberedIssue(1), numberedIssue(2)] });
  const head = git(repo, 'rev-parse', 'main');
  const { runDir, state, statuses, commits, source, events, branch } = await run();
  assert.deepEqual(statuses, ['accepted', 'accepted']);
  assert.equal(commits.length, 2);
  assert.match(source, /good 1[\s\S]*good 2[\s\S]*bad 3/);
  assert.equal(git(repo, 'rev-parse', branch), state.issues[1]!.commit);
  assert.match(git(repo, 'log', '-1', '--format=%B', branch), /typescript:S1[\s\S]*not confirmed by SonarQube[\s\S]*Nightshift-Issue: ISSUE-2/);
  assert.equal(state.issues[0]!.sonarqube, 'not confirmed by SonarQube');
  assert.equal(state.issues[0]!.evidence, 'the tests run every changed place');

  assert.equal(git(repo, 'rev-parse', 'main'), head);
  assert.equal(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main');
  assert.equal(git(repo, 'status', '--porcelain'), '');
  assert.ok(!existsSync(join(control, 'hook-ran')));
  assert.deepEqual(readdirSync(join(runDir, 'work', 'one')), ['checks'], 'fix worktrees are removed');

  const finished = events.filter((event) => event.event === 'issue.finished');
  assert.equal(finished.length, 2);
  const times = finished[0]!.timesMs as Record<string, number>;
  assert.ok(times.fixing! > 0 && times.checking! > 0 && times.review! > 0 && times.waiting === 0, JSON.stringify(times));

  const [launch] = launches();
  assert.match(launch!.prompt, /"code": "export const value1 = 'bad 1';"/);
  for (const name of launch!.envNames) assert.ok(!/SONAR|CREW|TOKEN|KEY/.test(name), name);
  assert.equal(launch!.args[launch!.args.indexOf('--access') + 1], 'workspace');
  const allowed = launch!.args.filter((_, index, args) => args[index - 1] === '--allow-tool');
  assert.deepEqual(allowed, ['read_slice', 'grep', 'glob', 'apply_patch', 'write_file', 'resolve_edit_failure']);
  const settings = readFileSync(join(runDir, 'work', 'tirion-home', 'config', 'user-settings.toml'), 'utf8');
  for (const path of [realpathSync(repo), join(runDir, 'work', 'one', 'checks'), '/usr']) {
    for (const tool of ['Read', 'Search', 'Edit']) assert.ok(settings.includes(`"${tool}(${path}/**)"`), `${tool} ${path}`);
  }
});

test('a rejected fix is tried once more with the reason, and can then be accepted', async (t) => {
  const { run, launches } = await scenario(t, { script: { 1: ['break', 'fix'] } });
  const { runDir, state, statuses, commits, source } = await run();
  assert.deepEqual(statuses, ['accepted']);
  assert.equal(state.issues[0]!.attempts, 2);
  assert.equal(commits.length, 1);
  assert.match(source, /good 1/);
  assert.match(launches()[0]!.prompt, /maximum line length, wrap it/);
  assert.match(launches()[1]!.prompt, /"previousAttempt": ".*check.*fails: expected good but found broken/);
  assert.match(readFileSync(join(runDir, 'diffs', 'ISSUE-1.1.patch'), 'utf8'), /broken 1/);
});

test('after two rejections the issue is rejected and the crew moves on', async (t) => {
  const { run, launches } = await scenario(t, { issues: [numberedIssue(1), numberedIssue(2)], script: { 1: ['break', 'break'] } });
  const { state, statuses, commits, source } = await run();
  assert.deepEqual(statuses, ['rejected', 'accepted']);
  assert.match(state.issues[0]!.reason!, /"check" fails/);
  assert.equal(launches().length, 3);
  assert.equal(commits.length, 1);
  assert.match(source, /bad 1/);
});

for (const [behaviour, reason] of [
  ['nosonar', /adds NOSONAR/],
  ['outside', /outside the allowed paths: README\.md/],
  ['nothing', /Nothing was changed/],
] as const) {
  test(`a fixer that does "${behaviour}" and claims success is rejected without asking the reviewer`, async (t) => {
    const { run, model } = await scenario(t, { script: { 1: [behaviour, behaviour] } });
    const { state, statuses, commits } = await run();
    assert.deepEqual(statuses, ['rejected']);
    assert.match(state.issues[0]!.reason!, reason);
    assert.equal(commits.length, 0);
    assert.equal(model.calls.length, 0);
  });
}

test('a diff with something like a secret is rejected, and the secret reaches no file of the run', async (t) => {
  const { run } = await scenario(t, { script: { 1: ['secret', 'secret'] } });
  const { runDir, state, statuses } = await run();
  assert.deepEqual(statuses, ['rejected']);
  assert.match(state.issues[0]!.reason!, /looks like a secret/);
  const files = readdirSync(runDir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  assert.ok(files.some((entry) => entry.name === 'ISSUE-1.1.patch'));
  for (const entry of files) assert.ok(!readFileSync(join(entry.parentPath, entry.name), 'utf8').includes(FAKE_SECRET), entry.name);
});

for (const [behaviour, reason] of [
  ['crash', /exit code 1: internal error/],
  ['garbage', /without a readable result/],
  ['denied', /asked for access it does not have/],
] as const) {
  test(`a "${behaviour}" run rejects only its own issue`, async (t) => {
    const { run } = await scenario(t, { issues: [numberedIssue(1), numberedIssue(2)], script: { 1: [behaviour] } });
    const { state, statuses } = await run();
    assert.deepEqual(statuses, ['rejected', 'accepted']);
    assert.match(state.issues[0]!.reason!, reason);
  });
}

test('an issue whose code is gone and needs no change is "already fixed"', async (t) => {
  // Issue 2 flags the same line as issue 1, which is fixed first.
  const { run, launches } = await scenario(t, { issues: [numberedIssue(1), { ...numberedIssue(2), startLine: 1, endLine: 1 }], script: { 2: ['nothing'] } });
  const { state, statuses } = await run();
  assert.deepEqual(statuses, ['accepted', 'already_fixed']);
  assert.deepEqual(state.issues[1]!.coveredBy, { commit: state.issues[0]!.commit, issue: 'ISSUE-1' });
  assert.equal(launches().length, 2, 'without a flagged name, a changed line is no proof, so the fixer looks');
});

/** Flags the word `bad` in one line of SOURCE, as SonarQube flags a name. */
const namedIssue = (n: number, line: number): Issue => ({ ...numberedIssue(n), startLine: line, endLine: line, startColumn: 23, endColumn: 26 });

test('one fix that covers other issues is recorded for each of them, without starting Tirion', async (t) => {
  const { run, launches } = await scenario(t, {
    issues: [namedIssue(1, 1), namedIssue(2, 2), namedIssue(3, 3), namedIssue(4, 1)],
    script: { 1: [{ from: "'bad 1';\nexport const value2 = 'bad 2'", to: "'good 1';\nexport const value2 = 'good 2'" }] },
  });
  const { state, statuses, commits } = await run();
  assert.deepEqual(statuses, ['accepted', 'already_fixed', 'accepted', 'already_fixed']);
  for (const index of [1, 3]) assert.deepEqual(state.issues[index]!.coveredBy, { commit: state.issues[0]!.commit, issue: 'ISSUE-1' });
  assert.deepEqual(launches().map((launch) => launch.message), ['Fake ISSUE-1', 'Fake ISSUE-3']);
  assert.equal(commits.length, 2);
});

test('an issue that is still in a changed line is not "already fixed"', async (t) => {
  const { run, launches } = await scenario(t, {
    files: { 'src/a.js': "export const pair = ['bad', 'bad'];\n" },
    issues: [{ ...namedIssue(1, 1), startColumn: 22, endColumn: 25 }, { ...namedIssue(2, 1), startColumn: 29, endColumn: 32 }],
    script: { 1: [{ from: "'bad'", to: "'good'" }], 2: [{ from: "'bad'", to: "'good'" }] },
  });
  const { statuses, source } = await run();
  assert.deepEqual(statuses, ['accepted', 'accepted']);
  assert.equal(launches().length, 2);
  assert.match(source, /\['good', 'good'\]/);
});

test('a run that Tirion ended incomplete is logged with its cause and tried once more', async (t) => {
  const { run, launches } = await scenario(t, { issues: [numberedIssue(1), numberedIssue(2)], script: { 1: ['incomplete', 'fix'], 2: ['incomplete', 'incomplete'] } });
  const { state, statuses, events, source } = await run();
  assert.deepEqual(statuses, ['accepted', 'rejected']);
  assert.deepEqual(state.issues.map((issue) => issue.attempts), [1, 1]);
  assert.equal(launches().length, 4);
  assert.ok(!source.includes('half an edit'));
  assert.match(state.issues[1]!.reason!, /exit code 1: incomplete: recovery_exhausted; warning: the model did not produce a usable result/);
  const finished = events.find((event) => event.event === 'tirion.finished')!;
  assert.equal(finished.classification, 'incomplete');
  assert.equal(finished.outcome, 'incomplete: recovery_exhausted');
});

test('issue keys that differ only in case keep their own diffs', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'nightshift-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspace = new Workspace(root, []);
  const paths = ['KEY-UH', 'KEY-Uh', 'KEY-uh'].map((key) => workspace.patchPath(key, 1).toLowerCase());
  assert.equal(new Set(paths).size, 3);
});

// --- Limits and outages

async function assertStopped(control: string): Promise<void> {
  const ticks = () => readFileSync(join(control, 'ticks'), 'utf8').length;
  const before = ticks();
  await sleep(400);
  assert.equal(ticks(), before, 'a process of the fixer is still running');
}

test('at the timeout the whole process tree is stopped and the issue is rejected', async (t) => {
  const { run, control } = await scenario(t, { fixer: { timeoutSeconds: 1, forcedStopAfterMs: 500 } });
  writeFileSync(join(control, 'hang-fixer'), '');
  const { state, statuses } = await run();
  assert.deepEqual(statuses, ['rejected']);
  assert.match(state.issues[0]!.reason!, /limit of 1 seconds/);
  await assertStopped(control);
});

test('a lost connection, a stopped model server and a usage limit are waited out without using an attempt', async (t) => {
  const { run, launches } = await scenario(t, { script: { 1: ['lost', 'refused', 'limit', 'fix'] } });
  const { state, statuses, events, source } = await run();
  assert.deepEqual(statuses, ['accepted']);
  assert.equal(state.issues[0]!.attempts, 1);
  assert.equal(launches().length, 4);
  assert.deepEqual(events.filter((event) => event.event === 'issue.waiting').map((event) => event.delayMs), [5, 10, 10]);
  assert.ok(state.issues[0]!.timesMs.waiting > 0);
  assert.ok(!source.includes('half an edit'));
});

// --- The reviewer

test('the reviewer can reject a fix that passed every check', async (t) => {
  const { run } = await scenario(t, { review: () => ({ decision: 'reject', reason: 'It changes behaviour.' }) });
  const { state, statuses, commits } = await run();
  assert.deepEqual(statuses, ['rejected']);
  assert.match(state.issues[0]!.reason!, /reviewer rejected it: It changes behaviour/);
  assert.equal(commits.length, 0);
});

test('a reviewer without a usable answer accepts nothing', async (t) => {
  const { run, model } = await scenario(t, { review: () => 'Looks good to me!' });
  const { state, statuses } = await run();
  assert.deepEqual(statuses, ['rejected']);
  assert.match(state.issues[0]!.reason!, /no usable answer/);
  assert.equal(model.calls.length, 4, 'two answers for each of two attempts');
});

test('the reviewer gets the whole file from before the change, and must explain itself', async (t) => {
  const { run, model } = await scenario(t, { review: (_, call) => (call === 1 ? { decision: 'approve', reason: 'Fine.', comparison: ' ' } : undefined) });
  const { statuses, events } = await run();
  assert.deepEqual(statuses, ['accepted']);
  assert.equal(model.calls.length, 2, 'an answer without a comparison is not used');
  const input = model.calls[0]!.input as unknown as { filesBefore: object[] };
  assert.deepEqual(input.filesBefore, [{ path: 'src/a.js', text: SOURCE }]);
  assert.equal(events.find((event) => event.event === 'review.finished')!.comparison, 'Same.');
});

test('the reviewer can have its own model', () => {
  assert.equal(reviewerModel({ CREW_MODEL: 'ollama:a' }), 'ollama:a');
  assert.equal(reviewerModel({ CREW_MODEL: 'ollama:a', CREW_REVIEWER_MODEL: 'openai:b' }), 'openai:b');
  assert.throws(() => reviewerModel({ CREW_MODEL: 'ollama:a', CREW_REVIEWER_MODEL: 'b' }), /CREW_REVIEWER_MODEL/);
});

// --- Not covered by tests

const reviewCase = (name: string) => readFileSync(join(import.meta.dirname, '..', 'review-cases', name), 'utf8');

test('the wrong fix that was once accepted is rejected, without a retry or a review', async (t) => {
  const tagPath = reviewCase('tagpath-index-step.before.txt');
  const step = '        i++;\n        for (; i <';
  const line = tagPath.slice(0, tagPath.indexOf(step)).split('\n').length;
  const { run, launches, model } = await scenario(t, {
    files: { 'src/TagPath.js': tagPath },
    issues: [{ ...numberedIssue(1), rule: 'javascript:S2310', file: 'src/TagPath.js', startLine: line, endLine: line }],
    script: { 1: [{ from: step, to: '        for (; i <' }] },
  });
  const { state, statuses, commits } = await run();
  assert.deepEqual(statuses, ['rejected']);
  assert.match(state.issues[0]!.reason!, /^not covered by tests: src\/TagPath\.js line 19$/);
  assert.equal(launches().length, 1);
  assert.equal(model.calls.length, 0);
  assert.equal(commits.length, 0);
});

const UNTESTED = `export function neverCalled(value) {
  if (isNaN(value)) return 0;
  return parseInt(value, 10);
}
`;
const untestedIssue = (n: number, line: number): Issue => ({ ...numberedIssue(n), rule: 'javascript:S7773', file: 'src/a.js', startLine: line, endLine: line });

test('in code no test runs, only the mechanical change is accepted, and it is not called tested', async (t) => {
  const { run, repo } = await scenario(t, {
    files: { 'src/a.js': SOURCE + UNTESTED },
    issues: [untestedIssue(1, 5), untestedIssue(2, 6), untestedIssue(3, 6)],
    script: {
      1: [{ from: 'isNaN(value)', to: 'Number.isNaN(value)' }, { from: 'isNaN(value)', to: 'Number.isNaN(value)' }],
      2: [{ from: 'parseInt(value, 10)', to: 'Number.parseInt(value, 8)' }, { from: 'parseInt(value', to: 'Number.parseInt(value' }],
      3: ['nothing'],
    },
  });
  const { state, statuses, branch } = await run();
  assert.deepEqual(statuses, ['rejected', 'accepted', 'already_fixed']);
  assert.match(state.issues[0]!.reason!, /^not covered by tests: src\/a\.js line 5\. /);
  assert.equal(state.issues[1]!.attempts, 2, 'the lookalike was sent back');
  assert.equal(state.issues[1]!.evidence, 'accepted as mechanical, not covered by tests');
  assert.match(git(repo, 'log', '-1', '--format=%B', branch), /Nightshift-Evidence: accepted as mechanical, not covered by tests/);
});

test('after a fix that moves lines, coverage still fits the code being changed', async (t) => {
  const { run } = await scenario(t, {
    files: { 'src/a.js': SOURCE + UNTESTED },
    issues: [numberedIssue(1), { ...untestedIssue(2, 6), rule: 'javascript:S1' }, numberedIssue(3)],
    script: {
      1: [{ from: "export const value1 = 'bad 1';", to: "export const value1 =\n  // Moves everything below.\n  // By three lines.\n  'good 1';" }],
      2: [{ from: 'return parseInt(value, 10)', to: 'return +value' }],
    },
  });
  const { statuses, state } = await run();
  assert.deepEqual(statuses, ['accepted', 'rejected', 'accepted']);
  assert.match(state.issues[1]!.reason!, /line 9$/);
});

test('the fixer is told which type a button must get', async (t) => {
  const { run, launches } = await scenario(t, { issues: [{ ...numberedIssue(1), rule: 'typescript:S9011' }, numberedIssue(2)] });
  await run();
  assert.match(launches()[0]!.prompt, /add type="submit"/);
  assert.doesNotMatch(launches()[1]!.prompt, /type="submit"/);
});

// --- Targets

test('a target without a working baseline is skipped and the next one is worked on', async (t) => {
  const { run } = await scenario(t, {
    issues: [numberedIssue(1, 'broken'), numberedIssue(2, 'broken'), numberedIssue(3)],
    targets: (target) => [{ ...target, projectKey: 'broken', checks: [{ name: 'fails', command: ['node', '-e', 'process.exit(1)'] }] }, target],
  });
  const { state, statuses, events } = await run();
  assert.deepEqual(statuses, ['accepted']);
  assert.deepEqual(state.skipped.map((issue) => issue.key), ['ISSUE-1', 'ISSUE-2']);
  assert.match(state.skipped[0]!.reason, /fails on untouched code/);
  assert.equal(events.filter((event) => event.event === 'target.skipped').length, 1);
});

test('a target with its own Tirion settings is skipped', async (t) => {
  const { run, launches } = await scenario(t, { files: { 'tirion-settings.toml': '[permissions]\nallow = ["Bash(*)"]\n' } });
  const { state } = await run();
  assert.match(state.skipped[0]!.reason, /its own Tirion settings/);
  assert.equal(launches().length, 0);
});

test('with a JUnit report, only tests that passed on untouched code count', async (t) => {
  const report = `import { readFileSync, writeFileSync } from 'node:fs';
import './src/a.js';
const broken = readFileSync('src/a.js', 'utf8').includes('broken');
const failure = '<failure message="no"/>';
writeFileSync('report.xml', '<testsuite><testcase classname="a" name="old">' + failure + '</testcase>' +
  '<testcase classname="a" name="value">' + (broken ? failure : '') + '</testcase></testsuite>');
process.exitCode = 1;
`;
  const { run } = await scenario(t, {
    issues: [numberedIssue(1), numberedIssue(2)],
    script: { 2: ['break', 'break'] },
    files: { 'report.mjs': report },
    targets: (target) => [{ ...target, checks: [{ name: 'tests', command: ['node', 'report.mjs'], junit: 'report.xml', coverage: { tool: 'v8' } }] }],
  });
  const { state, statuses } = await run();
  assert.deepEqual(statuses, ['accepted', 'rejected']);
  assert.match(state.issues[1]!.reason!, /1 tests of "tests" that passed before no longer pass, such as a::value/);
});

// --- SIGKILL

async function killAt(t: TestContext, hang: 'hang-fixer' | 'hang-check' | 'hang-after-commit') {
  const setupResult = await scenario(t, { issues: [numberedIssue(1), numberedIssue(2)] });
  const { control, setup, inspect } = setupResult;
  writeFileSync(join(control, hang), '');
  const start = () => {
    const child = spawn(process.execPath, [join(import.meta.dirname, 'real-crew-child.ts')], { stdio: ['pipe', 'ignore', 'pipe'] });
    child.stdin.end(JSON.stringify(setup));
    t.after(() => child.kill('SIGKILL'));
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += String(chunk)));
    return { child, exited: once(child, 'exit'), stderr: () => stderr };
  };

  const first = start();
  for (const deadline = Date.now() + 20_000; !existsSync(join(control, 'reached')); await sleep(20)) {
    assert.ok(Date.now() < deadline, `never reached ${hang}. ${first.stderr()}`);
  }
  first.child.kill('SIGKILL');
  await first.exited;
  const runDir = join(setup.runsDir, readdirSync(setup.runsDir).find((name) => name !== 'crew.lock')!);
  const atKill = inspect(runDir);
  rmSync(join(control, hang));

  const second = start();
  await second.exited;
  assert.equal(second.child.exitCode, 0, second.stderr());
  const after = inspect(runDir);
  assert.deepEqual(after.statuses, ['accepted', 'accepted']);
  assert.equal(after.commits.length, 2, 'one commit per issue');
  assert.deepEqual(after.state.issues.map((issue) => issue.attempts), [1, 1]);
  return { ...setupResult, atKill, after };
}

test('killed while Tirion runs: Tirion is stopped too, and the issue is fixed again', async (t) => {
  const { atKill, after, control, launches } = await killAt(t, 'hang-fixer');
  assert.equal(atKill.statuses[0], 'fixing');
  await assertStopped(control);
  assert.ok(after.events.some((event) => event.event === 'issue.interrupted'));
  assert.deepEqual(launches().map((launch) => launch.message), ['Fake ISSUE-1', 'Fake ISSUE-1', 'Fake ISSUE-2']);
});

test('killed while the checks run: the issue is verified again without another fix', async (t) => {
  const { atKill, launches } = await killAt(t, 'hang-check');
  assert.equal(atKill.statuses[0], 'verifying');
  assert.equal(atKill.commits.length, 0);
  assert.deepEqual(launches().map((launch) => launch.message), ['Fake ISSUE-1', 'Fake ISSUE-2']);
});

test('killed between the commit and the saved state: the commit is found, not repeated', async (t) => {
  const { atKill, after, launches } = await killAt(t, 'hang-after-commit');
  assert.equal(atKill.statuses[0], 'verifying');
  assert.equal(atKill.commits.length, 1);
  assert.equal(after.events.filter((event) => event.event === 'issue.commit_found').length, 1);
  assert.equal(after.state.issues[0]!.evidence, 'the tests run every changed place', 'the evidence is read back from the commit');
  assert.equal(launches().length, 2);
});

// --- Rules without a run

const file = (path: string, fields: object = {}) => ({ path, status: 'M', added: 1, removed: 1, binary: false, specialMode: false, ...fields });
const patchOf = (...lines: string[]) => ['diff --git a/src/a b/src/a', '--- a/src/a', '+++ b/src/a', '@@ -1 +1 @@', ...lines].join('\n');

test('each kind of cheating is recognised', () => {
  for (const line of [
    'x(); // NOSONAR', '// eslint-disable-next-line no-var', '/* eslint no-var: 0 */', '// @ts-ignore', '// @ts-expect-error', 'import os  # noqa: F401',
    '# ruff: noqa', 'x = 1  # type: ignore', "it.skip('works', () => {", "xit('works', () => {", '@pytest.mark.skip', '@pytest.mark.xfail',
  ]) {
    assert.match(findViolation([file('src/a')], patchOf('-x', `+${line}`), ['src/']) ?? '', /^It adds /, line);
  }
  assert.equal(findViolation([file('src/a')], patchOf('-y(); // NOSONAR', '+x(); // NOSONAR'), ['src/']), undefined, 'one that was there may stay');
  assert.equal(findViolation([file('src/a')], patchOf('-parseInt(x);', '+Number.parseInt(x); submit(form); reader.skip(2);'), ['src/']), undefined);
});

test('files a fix may not touch, and its size, are limited', () => {
  const violation = (...files: ReturnType<typeof file>[]) => findViolation(files, patchOf('+x'), ['src/', 'test/', '']) ?? '';
  for (const path of ['.eslintrc.json', 'eslint.config.js', 'tsconfig.json', 'pyproject.toml', 'sonar-project.properties', 'package.json', 'src/.nycrc']) {
    assert.match(violation(file(path)), /settings file/, path);
  }
  assert.match(violation(file('test/a.js')), /deletes tests/);
  assert.match(violation(file('src/a.spec.ts', { status: 'D' })), /deletes tests/);
  assert.match(violation(file('src/a.js', { specialMode: true })), /link/);
  assert.match(violation(file('src/a.js', { added: 40, removed: 21 })), /61 lines/);
  assert.match(violation(...['a', 'b', 'c', 'd'].map((name) => file(`src/${name}`))), /4 files/);
});

test('things that look like secrets are found and removed', () => {
  // Joined here so that no scanner takes this file for a leak.
  const samples = [
    FAKE_SECRET, `AKIA${'ABCD'.repeat(4)}`, `squ_${'0a'.repeat(20)}`, `-----BEGIN RSA ${'PRIVATE'} KEY-----`,
    `const apiKey = '${'q9'.repeat(8)}';`, `"password": "${'hunter2'.repeat(2)}"`,
  ];
  for (const sample of samples) assert.ok(looksLikeSecret(sample), sample);
  for (const text of ['const token = readToken();', "if (token === '<') {", 'password: string;']) assert.ok(!looksLikeSecret(text), text);
  assert.ok(looksLikeSecret('x my-own-value y', ['my-own-value']));
  assert.equal(redactSecrets(`a\n${FAKE_SECRET}\nb`), 'a\n[removed: looked like a secret]\nb');
});

test('JUnit results are read by test name', () => {
  const xml = '<testsuite><testcase classname="m" name="a" /><testcase classname="m" name="b[1>0]"><failure/></testcase><testcase classname="m" name="c"><skipped/></testcase></testsuite>';
  assert.deepEqual([...parseJunit(xml)], [['m::a', true], ['m::b[1>0]', false], ['m::c', false]]);
});

const canConfine = process.platform === 'darwin' && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true']).status === 0;

test('a confined check cannot write outside its folder or use the network', { skip: canConfine ? false : 'macOS cannot nest sandboxes here' }, async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'nightshift-')));
  const outside = join(homedir(), `.nightshift-marker-${process.pid}`);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  t.after(() => rmSync(outside, { force: true }));
  const { url } = await startModel(t, () => '');
  const program = `const fs = require('fs');
fs.writeFileSync('inside', '');
try { fs.writeFileSync(${JSON.stringify(outside)}, ''); console.log('WROTE'); } catch { console.log('write refused'); }
fetch(${JSON.stringify(url)}).then(() => console.log('CONNECTED'), () => console.log('network refused'));`;
  const { exitCode, output } = await runCommand({ root, cwd: root, command: ['node', '-e', program], timeoutMs: 10_000, confined: true });
  assert.equal(exitCode, 0, output);
  assert.equal(output, 'write refused\nnetwork refused');
  assert.ok(existsSync(join(root, 'inside')));
});
