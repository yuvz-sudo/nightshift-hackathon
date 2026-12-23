// Writing tests: which ones are kept, what they make possible, and what a kill does to them.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Agents, Planner } from '../src/agents.ts';
import { runCrew, type CrewOptions } from '../src/crew.ts';
import { programPath } from '../src/programs.ts';
import { createReporter } from '../src/reporter.ts';
import { StateStore, type Issue } from '../src/state.ts';
import { applyChange, chooseChanges, readSyntax } from '../src/syntax.ts';
import { TEST_RULE } from '../src/test-planner.ts';
import { describeProof, findTestViolation, isFailedAssertion, noticesEnough, parseProof } from '../src/test-rules.ts';
import { parseTargets, type Target } from '../src/targets.ts';
import type { Behaviour, Launch } from './fake-tirion.ts';
import { fakeAgents, fakeIssue, readLedger } from './fakes.ts';
import { realAgents } from './real-agents.ts';
import type { ChildSetup } from './real-crew-child.ts';
import { startModel } from './servers.ts';

const omegaHome = mkdtempSync(join(tmpdir(), 'nightshift-omega-'));
process.env.OMEGA_HOME = omegaHome;
after(() => rmSync(omegaHome, { recursive: true, force: true }));

const git = (repo: string, ...args: string[]) =>
  execFileSync(programPath('git'), ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...args], { encoding: 'utf8' }).trim();

const SOURCE = `export function used(value) {
  return value + 1;
}
export function grade(points) {
  if (points >= 50) {
    return 'pass';
  }
  return 'fail';
}
`;
/** Runs what the target has, and every new test. */
const CHECK = `import { existsSync, readdirSync } from 'node:fs';
import { used } from './src/calc.js';
if (used(1) !== 2) process.exitCode = 1;
for (const name of existsSync('spec') ? readdirSync('spec') : []) await import('./spec/' + name);
`;
const TASK = 'Write a test for grade';
const testOf = (...lines: string[]) => ["import assert from 'node:assert/strict';", "import { grade } from '../src/calc.js';", ...lines, ''].join('\n');
const GOOD = testOf("assert.equal(grade(50), 'pass');", "assert.equal(grade(49), 'fail');");

const FIX: Behaviour = { from: 'points >= 50', to: '50 <= points' };
const blockedIssue: Issue = { ...fakeIssue('ISSUE-1'), target: 'one', file: 'src/calc.js', startLine: 5, endLine: 5 };

interface Scenario {
  readonly script: Record<string, Behaviour[]>;
  readonly issues?: readonly Issue[];
  readonly tests?: ChildSetup['tests'];
  readonly files?: Record<string, string>;
  readonly approve?: boolean;
}

async function scenario(t: TestContext, { script, issues = [], tests = { one: 1 }, files = {}, approve = true }: Scenario) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'nightshift-')));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const control = join(root, 'control');
  mkdirSync(control);
  writeFileSync(join(control, 'script.json'), JSON.stringify(script));
  const repo = join(root, 'clone');
  execFileSync(programPath('git'), ['init', '-q', '-b', 'main', repo]);
  for (const [name, content] of Object.entries({ 'src/calc.js': SOURCE, 'check.mjs': CHECK, 'package.json': '{"type":"module"}', 'spec/.keep.js': '', ...files })) {
    mkdirSync(join(repo, name, '..'), { recursive: true });
    writeFileSync(join(repo, name), content);
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'base');

  const model = await startModel(t, (input) => {
    if ('diff' in input) return { oldBehaviour: 'Old.', newBehaviour: 'New.', comparison: 'Same.', decision: 'approve', reason: 'Fine.' };
    if ('test' in input) return { asserted: 'A.', intended: 'B.', comparison: 'C.', decision: approve ? 'approve' : 'reject', reason: 'Because.' };
    return { summary: 'Some work was done.' };
  });
  const target: Target = {
    projectKey: 'one', clonePath: repo, defaultBranch: 'main', allowedPaths: ['src/'], skipRulePrefixes: [], install: [],
    checks: [{ name: 'check', command: ['node', 'check.mjs'], coverage: { tool: 'v8' } }],
    tests: { check: 'check', file: 'spec/nightshift_{name}.js', command: ['node', '{file}'], examples: ['check.mjs'] },
  };
  const setup: ChildSetup = { control, runsDir: join(root, 'runs'), targets: [target], issues, modelUrl: model.url, tests };
  const inspect = (runDir: string) => {
    const { state } = StateStore.load(runDir)!;
    const branch = `nightshift/${runDir.split('/').at(-1)!}`;
    return {
      runDir, state, branch,
      statuses: state.issues.map(({ status }) => status),
      events: readLedger(join(runDir, 'events.jsonl')).map((line) => JSON.parse(line) as { event: string } & Record<string, unknown>),
      commits: git(repo, 'log', '--format=%s', `main..${branch}`).split('\n').filter(Boolean),
      changed: git(repo, 'diff', '--name-status', 'main', branch).split('\n').filter(Boolean),
    };
  };
  const run = async () => {
    const result = inspect(await runCrew({
      runsDir: setup.runsDir,
      agents: (runDir): Agents => ({
        ...fakeAgents({ ledger: join(control, 'ledger'), issues }),
        ...realAgents(runDir, setup),
        reporter: createReporter({ runDir, model: 'ollama:test-model', env: { OLLAMA_HOST: model.url } }),
      }),
    }));
    return { ...result, report: readFileSync(join(result.runDir, 'report.md'), 'utf8') };
  };
  const launches = () => readLedger(join(control, 'launches.jsonl')).map((line) => JSON.parse(line) as Launch);
  return { root, repo, control, setup, model, inspect, run, launches };
}

// --- Which tests are kept

test('a rejected fix is accepted after its code got a test', async (t) => {
  const { run, launches } = await scenario(t, { issues: [blockedIssue], tests: true, script: { 'Fake ISSUE-1': [FIX, FIX], [TASK]: [{ write: { TEST: GOOD } }] } });
  const { state, statuses, changed, commits, events, branch } = await run();
  assert.deepEqual(statuses, ['accepted', 'accepted'], JSON.stringify(state.issues, null, 1));
  const [fix, written] = state.issues;
  assert.equal(fix!.attempts, 2);
  assert.equal(fix!.evidence, 'the tests run every changed place');
  assert.deepEqual(written!.test!.mustRun, [5]);
  assert.deepEqual(written!.proof, { linesNewlyRun: 4, changesTried: 4, changesCaught: 4 });
  assert.deepEqual(changed, ['M\tsrc/calc.js', `A\t${written!.test!.path}`].toSorted((a, b) => a.slice(2).localeCompare(b.slice(2))));
  assert.deepEqual(commits, ['Fix typescript:S1 in src/calc.js', 'Add a test for grade in src/calc.js']);
  assert.ok(branch);
  assert.deepEqual(launches().map(({ message }) => message), ['Fake ISSUE-1', TASK, 'Fake ISSUE-1']);
  assert.match(launches()[1]!.prompt, /"untestedLines": \[\s*4,\s*5,\s*6,\s*8\s*\]/);
  assert.equal(events.filter(({ event }) => event === 'test.repeated').length, 1);
});

for (const [what, content, reason] of [
  ['asserts nothing', testOf('grade(60);', 'grade(40);'), /noticed 0 of 4 broken versions/],
  ['notices too little', testOf('grade(60);', "assert.notEqual(grade(40), undefined);"), /noticed 1 of 4 broken versions/],
  ['is flaky', testOf("import { appendFileSync, readFileSync } from 'node:fs';", "appendFileSync('count', 'x');", "assert.notEqual(readFileSync('count', 'utf8'), 'xx');", "assert.equal(grade(50), 'pass');"), /flaky: it passed 2 of 3 times/],
  ['does not work', testOf('missing();'), /The test itself does not work: .*missing is not defined/],
  ['uses the clock', testOf("assert.equal(grade(Date.now()), 'pass');"), /uses the real clock/],
  ['runs nothing new', "import assert from 'node:assert/strict';\nimport { used } from '../src/calc.js';\nassert.equal(used(1), 2);\n", /runs no line/],
] as const) {
  test(`a test that ${what} is rejected`, async (t) => {
    const { run, launches } = await scenario(t, { script: { [TASK]: [{ write: { TEST: content } }, { write: { TEST: content } }] } });
    const { state, statuses, commits } = await run();
    const { prompt } = launches()[1]!;
    const retry = JSON.parse(prompt.slice(prompt.indexOf('\n{'))) as { previousTest: string; previousAttempt: string };
    assert.equal(retry.previousTest, content.trimEnd());
    assert.match(retry.previousAttempt, reason);
    assert.deepEqual(statuses, ['rejected']);
    assert.match(state.issues[0]!.reason!, reason);
    assert.equal(state.issues[0]!.possibleBug, undefined);
    assert.deepEqual(commits, []);
  });
}

test('a test task that also changes source code or another test is rejected', async (t) => {
  const { run } = await scenario(t, { script: { [TASK]: [{ write: { TEST: GOOD, 'src/calc.js': `${SOURCE}// x\n` } }, { write: { TEST: GOOD, 'spec/other.js': '1;\n' } }] } });
  const { state, statuses, commits, events } = await run();
  assert.deepEqual(statuses, ['rejected']);
  const reasons = events.filter(({ event, reason }) => event === 'issue.moved' && reason).map(({ reason }) => String(reason));
  assert.match(reasons[0]!, /may only add spec\/nightshift_.*, but it changes src\/calc\.js/);
  assert.match(state.issues[0]!.reason!, /but it changes spec\/other\.js/);
  assert.deepEqual(commits, []);
});

test('a test that the reviewer refuses is not kept', async (t) => {
  const { run } = await scenario(t, { approve: false, script: { [TASK]: [{ write: { TEST: GOOD } }, { write: { TEST: GOOD } }] } });
  const { state, commits } = await run();
  assert.match(state.issues[0]!.reason!, /reviewer rejected it: Because/);
  assert.deepEqual(commits, []);
});

test('a test that fails on unchanged code is reported as a possible bug and not kept', async (t) => {
  const wrong: Behaviour = { write: { TEST: testOf("assert.equal(grade(49), 'pass');") } };
  const { run } = await scenario(t, { script: { [TASK]: [wrong, wrong] } });
  const { state, statuses, commits, report } = await run();
  assert.deepEqual(statuses, ['rejected']);
  assert.match(state.issues[0]!.possibleBug!.output, /AssertionError/);
  assert.deepEqual(commits, []);
  const section = report.slice(report.indexOf('## Possible bugs for a person'));
  assert.ok(section.includes("assert.equal(grade(49), 'pass');"), report);
  assert.match(section, /AssertionError/);
});

test('a possible bug stays in the report when a second test is kept', async (t) => {
  const { run } = await scenario(t, { script: { [TASK]: [{ write: { TEST: testOf("assert.equal(grade(49), 'pass');") } }, { write: { TEST: GOOD } }] } });
  const { statuses, commits, report } = await run();
  assert.deepEqual(statuses, ['accepted']);
  assert.equal(commits.length, 1);
  assert.match(report, /1 possible bug found by tests/);
  assert.match(report, /It was not kept\. Another test of the same function was\./);
});

test('when Tirion ends without a test file, it is asked again within the same try', async (t) => {
  const { run, launches } = await scenario(t, { script: { [TASK]: ['nothing', { write: { TEST: GOOD } }] } });
  const { state, statuses } = await run();
  assert.deepEqual(statuses, ['accepted']);
  assert.equal(state.issues[0]!.attempts, 1);
  assert.equal(launches().length, 2);
});

test('functions of medium size get a test before large and tiny ones, the largest of them first', async (t) => {
  const sized = (name: string, lines: number) => `export function ${name}(a) {\n${'  a += 2;\n'.repeat(lines)}  return a;\n}\n`;
  const names = ['large', 'medium', 'smaller', 'tiny'];
  const nothing: Behaviour[] = ['nothing', 'nothing', 'nothing', 'nothing'];
  const { run } = await scenario(t, {
    tests: { one: 5 },
    files: { 'src/large.js': sized('large', 40), 'src/medium.js': sized('medium', 15), 'src/smaller.js': sized('smaller', 6), 'src/tiny.js': sized('tiny', 1) },
    script: Object.fromEntries([...names, 'grade'].map((name) => [`Write a test for ${name}`, nothing])),
  });
  const { state } = await run();
  assert.deepEqual(state.issues.map(({ test: task }) => task!.functionName), ['medium', 'smaller', 'grade', 'large', 'tiny']);
});

test('files that no test loads count as untested, and those that cannot be loaded go to a person', async (t) => {
  const { run } = await scenario(t, {
    files: { 'src/lonely.js': 'export function big(a) {\n  if (a === 1) {\n    return 1;\n  }\n  if (a === 2) {\n    return 2;\n  }\n  return 3;\n}\n', 'src/broken.js': "import { nothing } from './calc.js';\nnothing();\n" },
    script: { 'Write a test for big': [{ write: { TEST: "import assert from 'node:assert/strict';\nimport { big } from '../src/lonely.js';\nassert.deepEqual([1, 2, 4].map(big), [1, 2, 3]);\n" } }] },
  });
  const { state, statuses, report } = await run();
  assert.deepEqual(statuses, ['accepted']);
  assert.equal(state.issues[0]!.file, 'src/lonely.js', 'the largest untested function comes first');
  assert.deepEqual(state.brokenFiles?.map(({ file }) => file), ['src/broken.js']);
  assert.match(state.brokenFiles?.[0]?.output ?? '', /SyntaxError.*nothing/);
  assert.deepEqual(state.untestedLeft, { one: 1 });
  assert.match(report.slice(report.indexOf('## Possible bugs for a person')), /src\/broken\.js/);
});

// --- SIGKILL

for (const hang of ['hang-fixer', 'hang-after-commit'] as const) {
  test(`killed during a test task (${hang}): it is neither lost nor repeated`, async (t) => {
    const { control, setup, inspect, launches } = await scenario(t, { script: { [TASK]: [{ write: { TEST: GOOD } }, { write: { TEST: GOOD } }] } });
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
    for (const deadline = Date.now() + 30_000; !existsSync(join(control, 'reached')); await sleep(20)) assert.ok(Date.now() < deadline, first.stderr());
    first.child.kill('SIGKILL');
    await first.exited;
    rmSync(join(control, hang));
    const second = start();
    await second.exited;
    assert.equal(second.child.exitCode, 0, second.stderr());
    const { state, statuses, commits } = inspect(join(setup.runsDir, readdirSync(setup.runsDir).find((name) => name !== 'crew.lock')!));
    assert.deepEqual(statuses, ['accepted']);
    assert.deepEqual(commits, ['Add a test for grade in src/calc.js']);
    assert.deepEqual(state.issues[0]!.proof, { linesNewlyRun: 4, changesTried: 4, changesCaught: 4 });
    assert.equal(launches().length, hang === 'hang-fixer' ? 2 : 1);
  });
}

// --- Order and limits, with fake agents

async function fakeRun(t: TestContext, change: (agents: Agents) => Agents, options: Partial<CrewOptions> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'nightshift-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const ledger = join(root, 'ledger');
  const runDir = await runCrew({ runsDir: join(root, 'runs'), agents: change(fakeAgents({ ledger })), ...options });
  return { state: StateStore.load(runDir)!.state, calls: readLedger(ledger), runDir };
}
const queueOf = (issues: readonly Issue[]): Planner => ({ plan: () => Promise.resolve({ queue: issues, skipped: [] }) });
const testTask = (n: number): Issue => ({ ...fakeIssue(`TEST-${n}`), rule: TEST_RULE, file: `src/${n}.ts`, test: { functionName: 'f', path: `spec/${n}.js`, mustRun: [] } });

test('3 failed tries at tests for one file end the tests for it, while every fix there keeps its 2 tries', async (t) => {
  const inSameFile = (n: number): Issue => ({ ...testTask(n), file: fakeIssue('A').file });
  const { state, calls } = await fakeRun(t, (agents) => ({
    ...agents,
    // The failed fixes come first, so they would use up the limit if they counted.
    planner: queueOf([fakeIssue('A'), fakeIssue('B'), inSameFile(1), inSameFile(2), inSameFile(3), fakeIssue('C'), testTask(4)]),
    verifier: { ...agents.verifier, verify: ({ key }) => Promise.resolve({ accepted: key === 'TEST-4', reason: 'No.' }) },
  }));
  assert.deepEqual(state.issues.map(({ key, status, attempts }) => [key, status, attempts]), [
    ['A', 'rejected', 2], ['B', 'rejected', 2], ['TEST-1', 'rejected', 2], ['TEST-2', 'rejected', 1], ['C', 'rejected', 2], ['TEST-4', 'accepted', 1],
  ]);
  assert.deepEqual(state.skipped.map(({ key }) => key), ['TEST-3']);
  assert.match(state.skipped[0]!.reason, /3 failed tries at tests/);
  assert.ok(!calls.includes('fix:TEST-3'));
});

test('tests come after the issues, and new ones are looked for until none is left', async (t) => {
  const waiting = [testTask(1), testTask(2)];
  const published: boolean[] = [];
  const { calls } = await fakeRun(t, (agents) => ({
    ...agents,
    testPlanner: { next: () => { const task = waiting.shift(); return Promise.resolve({ ...(task ? { task } : {}), unblocked: [], brokenFiles: [], untestedLeft: {} }); } },
    publisher: { publishDue: (_store, _log, { final = false } = {}) => { published.push(final); return Promise.resolve(); } },
  }));
  assert.deepEqual(calls.filter((call) => call.startsWith('fix:')), ['fix:ISSUE-1', 'fix:ISSUE-2', 'fix:ISSUE-3', 'fix:TEST-1', 'fix:TEST-2']);
  assert.equal(published.filter(Boolean).length, 1);
  assert.equal(published.at(-1), true);
});

test('close to the end of the run no task starts any more', async (t) => {
  const issues = Array.from({ length: 100 }, (_, index) => ({ ...fakeIssue(`I-${index}`), file: `src/${index}.ts` }));
  let asked = 0;
  const { state, runDir } = await fakeRun(t, (agents) => ({
    ...agents,
    planner: queueOf(issues),
    fixer: { ...agents.fixer, fix: async () => { await sleep(100); return { fixed: true }; } },
    testPlanner: { next: () => { asked++; return Promise.resolve({ unblocked: [], brokenFiles: [], untestedLeft: {} }); } },
  }), { watchMs: 2000 });
  const end = Date.parse(state.watchUntil!);
  const starts = readLedger(join(runDir, 'events.jsonl')).map((line) => JSON.parse(line) as { event: string; to?: string; time: string }).filter(({ event, to }) => event === 'issue.moved' && to === 'fixing');
  assert.ok(starts.length > 0 && starts.length < 100);
  for (const { time } of starts) assert.ok(Date.parse(time) <= end - 450, time);
  assert.ok(state.issues.every(({ status }) => status === 'accepted'));
  assert.match(state.skipped[0]!.reason, /Not enough time/);
  assert.equal(asked, 0);
});

// --- Rules without a run

test('small changes break JavaScript and Python where they should', () => {
  const script = readSyntax('a.js', 'const f = (a) => {\n  if (a < 3) return true;\n  return a;\n};\n');
  assert.deepEqual(script.functions, [{ name: 'f', startLine: 1, endLine: 4 }]);
  const text = 'class A:\n    def f(self, é):\n        if "ü" == é:\n            return 1\n        return (é not in [2])\n';
  const python = readSyntax('a.py', text);
  assert.deepEqual(python.functions, [{ name: 'A.f', startLine: 2, endLine: 5 }]);
  const versions = python.changes.map((change) => applyChange(text, change).split('\n')[change.line - 1]!.trim());
  for (const line of ['if "ü" != é:', 'return None', 'return 2', 'return (é in [2])', 'return (é not in [3])']) assert.ok(versions.includes(line), `${line}: ${versions.join(' | ')}`);
  const [whole] = python.functions;
  const chosen = chooseChanges(python.changes, new Set([3, 5]), whole!, 2);
  assert.equal(chosen.length, 2);
  assert.ok(chosen.every(({ line }) => line === 3 || line === 5));
});

test('what a new test may hold is limited', () => {
  const file = { path: 'spec/a.js', status: 'A', added: 1, removed: 0, binary: false, specialMode: false };
  const check = (line: string, changes: object = {}) => findTestViolation([{ ...file, ...changes }], `diff --git a/x b/x\n@@ -0,0 +1 @@\n+${line}`, 'spec/a.js');
  assert.equal(check("expect(parse('1')).toBe(1);"), undefined);
  assert.equal(check('expect(new Date(2020, 1, 1)).toBe(x);'), undefined);
  for (const line of ['Math.random()', 'fetch("x")', 'import random', 'datetime.now()', 'process.env.HOME', "it.skip('x', f)", 'import http from "node:http";']) assert.ok(check(line), line);
  assert.match(check('x', { status: 'M' })!, /as a new text file/);
  assert.match(check('x', { added: 201 })!, /limit is 200/);
});

test('an unmet expectation is told from a broken test', () => {
  assert.ok(isFailedAssertion('  Message:\n    Expected 1 to equal 2.'));
  assert.ok(isFailedAssertion('E       assert 1 == 2'));
  assert.ok(!isFailedAssertion("ReferenceError: x is not defined"));
  assert.ok(!isFailedAssertion("E   ModuleNotFoundError: No module named 'x'"));
});

test('the numbers of a proof survive in the commit, and half of the broken versions must be caught', () => {
  const proof = { linesNewlyRun: 12, changesTried: 5, changesCaught: 3 };
  assert.deepEqual(parseProof(describeProof(proof)), proof);
  assert.equal(parseProof('the tests run every changed place'), undefined);
  const enough = (changesCaught: number, changesTried: number) => noticesEnough({ changesCaught, changesTried });
  assert.deepEqual([enough(3, 5), enough(2, 4), enough(1, 1), enough(2, 5), enough(0, 0)], [true, true, true, false, false]);
});

test('settings for tests must name a check with coverage', () => {
  const target = {
    projectKey: 'p', clonePath: 'x', defaultBranch: 'main', allowedPaths: ['src/'], skipRulePrefixes: [], install: [],
    checks: [{ name: 'a', command: ['a'], coverage: { tool: 'v8' } }, { name: 'b', command: ['b'] }],
  };
  const tests = { check: 'a', file: 'spec/{name}.js', command: ['a', '{file}'], examples: [] };
  assert.equal(parseTargets(JSON.stringify([{ ...target, tests }]))[0]!.tests!.check, 'a');
  for (const wrong of [{ check: 'b' }, { file: 'spec/x.js' }, { file: '../{name}.js' }, { command: ['a'] }]) {
    assert.throws(() => parseTargets(JSON.stringify([{ ...target, tests: { ...tests, ...wrong } }])), /no valid "tests"/);
  }
});
