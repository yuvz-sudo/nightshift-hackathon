import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Agents } from '../src/agents.ts';
import { loadTargets } from '../src/config.ts';
import { runCrew } from '../src/crew.ts';
import { assertOwned, createGitHub } from '../src/github.ts';
import { programPath } from '../src/programs.ts';
import { createReporter } from '../src/reporter.ts';
import { StateStore, type Issue } from '../src/state.ts';
import { parseTargets, type Target } from '../src/targets.ts';
import { branchHead, readCalls, readPulls, remotePath } from './fake-gh.ts';
import type { Behaviour, Launch } from './fake-tirion.ts';
import { fakeAgents, fakeIssue, readLedger } from './fakes.ts';
import { realAgents } from './real-agents.ts';
import type { ChildSetup } from './real-crew-child.ts';
import { startApi, startModel } from './servers.ts';

const omegaHome = mkdtempSync(join(tmpdir(), 'nightshift-omega-'));
process.env.OMEGA_HOME = omegaHome;
after(() => rmSync(omegaHome, { recursive: true, force: true }));

const REPOSITORY = 'yuvz-sudo/one';
const SOURCE = Array.from({ length: 12 }, (_, index) => `export const value${index + 1} = 'bad ${index + 1}';\n// ${index + 1}\n`).join('');
const numberedIssue = (n: number): Issue => ({ ...fakeIssue(`ISSUE-${n}`), target: 'one', file: 'src/a.js', startLine: 2 * n - 1, endLine: 2 * n - 1 });

function git(repo: string, ...args: string[]): string {
  return execFileSync(programPath('git'), ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...args], { encoding: 'utf8' }).trim();
}

/** What the fake SonarQube says about one pull request. */
interface FakeAnalysis {
  readonly commit: string;
  readonly gate: 'OK' | 'ERROR' | 'NONE';
  readonly failed?: readonly string[];
  readonly issues?: readonly { readonly type: string; readonly line: number }[];
}

interface Options {
  readonly issues?: number;
  readonly mergeWhenPassed?: boolean;
  readonly script?: Record<number, Behaviour[]>;
  readonly analysisLimitMs?: number;
  /** By default every pushed commit passes. */
  readonly analyse?: (head: string, base: string, source: string) => FakeAnalysis | undefined;
  readonly mergedIsAnalysed?: boolean;
  readonly stillOpen?: readonly string[];
  readonly repository?: string;
  readonly watchMs?: number;
  /** Writes one test, for a function that nothing runs. */
  readonly writesTest?: boolean;
}

async function scenario(t: TestContext, options: Options = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'nightshift-')));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const control = join(root, 'control');
  mkdirSync(control);
  writeFileSync(join(control, 'script.json'), JSON.stringify(Object.fromEntries(Object.entries(options.script ?? {}).map(([n, steps]) => [`Fake ISSUE-${n}`, steps]))));

  const clone = join(root, 'clone');
  execFileSync(programPath('git'), ['init', '-q', '-b', 'main', clone]);
  mkdirSync(join(clone, 'src'));
  writeFileSync(join(clone, 'src', 'a.js'), SOURCE);
  writeFileSync(join(clone, 'check.mjs'), "import { existsSync, readdirSync } from 'node:fs';\nimport './src/a.js';\nfor (const name of existsSync('spec') ? readdirSync('spec') : []) await import('./spec/' + name);\n");
  if (options.writesTest) {
    writeFileSync(join(clone, 'package.json'), '{"type":"module"}');
    writeFileSync(join(clone, 'src', 'b.js'), 'export function isBig(n) {\n  return n > 5;\n}\n');
    mkdirSync(join(clone, 'spec'));
    writeFileSync(join(clone, 'spec', 'old.js'), '1;\n');
    const written = "import assert from 'node:assert/strict';\nimport { isBig } from '../src/b.js';\nassert.deepEqual([5, 6].map(isBig), [false, true]);\n";
    writeFileSync(join(control, 'script.json'), JSON.stringify({ 'Write a test for isBig': [{ write: { TEST: written } }] }));
  }
  git(clone, 'add', '-A');
  git(clone, 'commit', '-qm', 'base');
  const remote = remotePath(control, REPOSITORY);
  execFileSync(programPath('git'), ['clone', '-q', '--bare', clone, remote]);
  const base = git(clone, 'rev-parse', 'main');
  // Pushes must never follow the clone's own remote, which could be the original project.
  git(clone, 'remote', 'add', 'origin', 'https://original.invalid/project.git');

  const analysisOf = (number: string | null) => {
    const pull = readPulls(control).find((candidate) => String(candidate.number) === number);
    if (!pull) return undefined;
    const head = pull.mergedHead ?? branchHead(control, REPOSITORY, pull.branch)!;
    return options.analyse ? options.analyse(head, base, git(remote, 'show', `${head}:src/a.js`)) : { commit: head, gate: 'OK' as const };
  };
  const sonarUrl = await startApi(t, (path, params): unknown => {
    if (path === '/api/project_pull_requests/list') {
      return {
        pullRequests: readPulls(control).flatMap(({ number }) => {
          const analysis = analysisOf(String(number));
          return analysis ? [{ key: String(number), status: { qualityGateStatus: analysis.gate }, commit: { sha: analysis.commit }, analysisDate: 'now' }] : [];
        }),
      };
    }
    if (path === '/api/qualitygates/project_status') {
      const failed = analysisOf(params.get('pullRequest'))?.failed ?? [];
      return { projectStatus: { conditions: failed.map((metricKey) => ({ status: 'ERROR', metricKey, actualValue: '3', errorThreshold: '1' })) } };
    }
    if (path === '/api/project_analyses/search') {
      return { analyses: options.mergedIsAnalysed === false ? [] : [{ revision: branchHead(control, REPOSITORY, 'main') }] };
    }
    if (path !== '/api/issues/search') return undefined;
    const keys = params.get('issues')?.split(',');
    const issues = keys
      ? keys.map((key) => ({ key, issueStatus: options.stillOpen?.includes(key) ? 'OPEN' : 'FIXED' }))
      : (analysisOf(params.get('pullRequest'))?.issues ?? []).map(({ type, line }, index) => ({
        key: `NEW-${index}`, rule: 'javascript:S1', message: 'New problem', component: 'one:src/a.js', severity: 'MAJOR', type, line,
      }));
    return { paging: { total: issues.length }, issues };
  });

  const model = await startModel(t, (input) =>
    'test' in input ? { asserted: 'A.', intended: 'B.', comparison: 'C.', decision: 'approve', reason: 'Fine.' }
    : 'diff' in input ? { oldBehaviour: 'Old.', newBehaviour: 'New.', comparison: 'Same.', decision: 'approve', reason: 'Fine.' } : { summary: 'Some fixes were published.' });
  const target: Target = {
    projectKey: 'one', clonePath: clone, defaultBranch: 'main', repository: options.repository ?? REPOSITORY, mergeWhenPassed: options.mergeWhenPassed ?? true,
    allowedPaths: ['src/'], skipRulePrefixes: [], install: [], checks: [{ name: 'check', command: ['node', 'check.mjs'], coverage: { tool: 'v8' } }],
    ...(options.writesTest ? { tests: { check: 'check', file: 'spec/{name}.js', command: ['node', '{file}'], examples: [] } } : {}),
  };
  const setup: ChildSetup = {
    control, runsDir: join(root, 'runs'), targets: [target], modelUrl: model.url, sonarUrl,
    issues: Array.from({ length: options.issues ?? 2 }, (_, index) => numberedIssue(index + 1)),
    ...(options.analysisLimitMs === undefined ? {} : { analysisLimitMs: options.analysisLimitMs }),
    ...(options.writesTest ? { tests: { one: 1 } } : {}),
  };

  const inspect = (runDir: string) => {
    const { state } = StateStore.load(runDir)!;
    return {
      runDir, state,
      statuses: state.issues.map((issue) => issue.status),
      publications: state.publications ?? [],
      events: readLedger(join(runDir, 'events.jsonl')).map((line) => JSON.parse(line) as { event: string } & Record<string, unknown>),
      pulls: readPulls(control),
      main: branchHead(control, REPOSITORY, 'main')!,
      mainSource: git(remote, 'show', 'main:src/a.js'),
    };
  };
  const agents = (runDir: string): Agents => ({
    ...fakeAgents({ ledger: join(control, 'ledger'), issues: setup.issues }),
    ...realAgents(runDir, setup),
    reporter: createReporter({ runDir, model: 'ollama:test-model', env: { OLLAMA_HOST: model.url } }),
  });
  const run = async () => {
    const result = inspect(await runCrew({ runsDir: setup.runsDir, agents, ...(options.watchMs === undefined ? {} : { watchMs: options.watchMs }) }));
    return { ...result, report: readFileSync(join(result.runDir, 'report.md'), 'utf8') };
  };
  return { root, clone, remote, control, setup, base, inspect, run };
}

const mergesIn = (control: string) => readCalls(control).filter(({ args }) => args.includes('PUT')).length;
const opensIn = (control: string) => readCalls(control).filter(({ args }) => args.includes('POST')).length;

// --- Verdicts

test('a pull request that SonarQube passed is merged, and what it closed is recorded', async (t) => {
  const { run, remote, clone, base, control } = await scenario(t, { stillOpen: ['ISSUE-2'] });
  const { publications, state, pulls, main, mainSource, report } = await run();
  assert.equal(publications.length, 1);
  const [publication] = publications;
  assert.equal(publication!.outcome, 'merged');
  assert.equal(publication!.mergeCommit, main);
  assert.deepEqual(publication!.checks.map(({ commit, verdict }) => [commit, verdict]), [[publication!.head, 'passed']]);
  assert.deepEqual([publication!.closed, publication!.notClosed], [['ISSUE-1'], ['ISSUE-2']]);
  assert.deepEqual(pulls.map(({ repository, base: into, state: is }) => [repository, into, is]), [[REPOSITORY, 'main', 'closed']]);
  assert.match(mainSource, /good 1[\s\S]*good 2/);
  assert.equal(git(remote, 'rev-parse', 'main^1'), base);
  assert.equal(git(remote, 'rev-parse', 'main^2'), publication!.head);
  assert.equal(git(clone, 'rev-parse', 'main'), base, "the clone's own branch is not touched");
  assert.match(state.issues[0]!.sonarqube!, /^passed by SonarQube in pull request 1, and closed/);
  assert.match(state.issues[1]!.sonarqube!, /^passed by SonarQube in pull request 1, but not reported as closed/);
  for (const text of ['## Pull requests', 'https://github.example/yuvz-sudo/one/pull/1', '**passed**', `Merged: yes, as \`${main}\``, 'Closed according to SonarQube', '`ISSUE-2`']) {
    assert.ok(report.includes(text), `${text}\n\n${report}`);
  }
  for (const { args } of readCalls(control)) assert.ok(args.some((arg) => arg.startsWith(`repos/${REPOSITORY}`)), `every call names the repository: ${args.join(' ')}`);
});

test('without permission to merge, a passed pull request is left for a person', async (t) => {
  const { run, base, control } = await scenario(t, { mergeWhenPassed: false });
  const { publications, state, pulls, main, report } = await run();
  assert.equal(publications[0]!.outcome, 'left for a person');
  assert.equal(pulls[0]!.state, 'open');
  assert.equal(main, base);
  assert.equal(mergesIn(control), 0);
  assert.match(state.issues[0]!.sonarqube!, /^passed by SonarQube/);
  assert.match(report, /passed SonarQube and waits for you to merge it: https/);
});

test('after a failed gate the fix that caused it is taken out, and the rest is checked once more and merged', async (t) => {
  const { run } = await scenario(t, {
    issues: 3,
    // Fails for as long as line 3, the place of issue 2, is changed. The new issue in line 1 is of another kind.
    analyse: (head, _, source) => (source.includes('good 2')
      ? { commit: head, gate: 'ERROR', failed: ['new_security_rating'], issues: [{ type: 'VULNERABILITY', line: 3 }, { type: 'CODE_SMELL', line: 1 }] }
      : { commit: head, gate: 'OK' }),
  });
  const { statuses, state, publications, mainSource, pulls, report } = await run();
  assert.deepEqual(statuses, ['accepted', 'rejected', 'accepted']);
  assert.match(state.issues[1]!.reason!, /^Taken out again, because SonarQube did not pass it: new_security_rating is 3/);
  const [publication] = publications;
  assert.deepEqual(publication!.checks.map(({ verdict }) => verdict), ['failed', 'passed']);
  assert.deepEqual([publication!.takenOut, publication!.issues, publication!.outcome], [['ISSUE-2'], ['ISSUE-1', 'ISSUE-3'], 'merged']);
  assert.match(mainSource, /good 1[\s\S]*bad 2[\s\S]*good 3/);
  assert.equal(pulls.length, 1);
  assert.match(report, /1 change had to be taken out of pull request 1/);
});

test('a gate that fails twice, or without a fix to blame, is not merged', async (t) => {
  for (const [failed, checks] of [['new_security_rating', 2], ['new_duplicated_lines_density', 1]] as const) {
    const { run, base, control } = await scenario(t, { analyse: (head) => ({ commit: head, gate: 'ERROR', failed: [failed], issues: [{ type: 'VULNERABILITY', line: 1 }] }) });
    const { publications, state, main, pulls, report } = await run();
    assert.equal(publications[0]!.outcome, 'not passed');
    assert.equal(publications[0]!.checks.length, checks);
    assert.match(publications[0]!.reason!, new RegExp(failed));
    assert.equal(main, base);
    assert.equal(mergesIn(control), 0);
    assert.equal(pulls[0]!.state, 'open');
    assert.match(state.issues[1]!.sonarqube!, /^not passed by SonarQube/);
    assert.match(report, /was not merged: The quality gate failed/);
  }
});

for (const [name, analyse, reason] of [
  ['a result for an older commit', (_: string, base: string): FakeAnalysis => ({ commit: base, gate: 'OK' }), /no result for commit .* The newest result is for commit/],
  ['no analysis before the time limit', () => undefined, /no result for commit .* within the limit/],
  ['an analysis without a verdict', (head: string): FakeAnalysis => ({ commit: head, gate: 'NONE' }), /no result for commit/],
] as const) {
  test(`${name} never counts as passed`, async (t) => {
    const { run, base, control } = await scenario(t, { analyse, analysisLimitMs: 150 });
    const { publications, state, main, events } = await run();
    assert.equal(publications[0]!.outcome, 'not passed');
    assert.deepEqual(publications[0]!.checks.map(({ verdict }) => verdict), ['no result']);
    assert.match(publications[0]!.reason!, reason);
    assert.equal(main, base);
    assert.equal(mergesIn(control), 0);
    assert.ok(!state.issues[0]!.sonarqube!.startsWith('passed'));
    assert.ok(events.some((event) => event.event === 'publish.waiting'));
    assert.equal(events.at(-1)!.event, 'run.completed');
  });
}

test('a merge whose analysis never comes is reported as merged, with no issue called closed', async (t) => {
  const { run } = await scenario(t, { mergedIsAnalysed: false, analysisLimitMs: 150 });
  const { publications, state } = await run();
  assert.equal(publications[0]!.outcome, 'merged');
  assert.equal(publications[0]!.closed, undefined);
  assert.match(publications[0]!.reason!, /no result for the merge commit/);
  assert.equal(state.issues[0]!.sonarqube, 'passed by SonarQube in pull request 1');
});

test('ten accepted fixes make a pull request, and the end of the queue makes another', async (t) => {
  const { run, control } = await scenario(t, { issues: 11 });
  const { publications, pulls, events } = await run();
  assert.deepEqual(publications.map(({ issues, outcome }) => [issues.length, outcome]), [[10, 'merged'], [1, 'merged']]);
  assert.equal(pulls.length, 2);
  assert.equal(opensIn(control), 2);
  const order = events.filter(({ event }) => event === 'issue.committed' || event === 'publish.merged').map(({ event }) => event);
  assert.equal(order.indexOf('publish.merged'), 10, 'the first one does not wait for the queue to end');
});

test('a short outage of GitHub is waited out', async (t) => {
  const { run, control } = await scenario(t);
  writeFileSync(join(control, 'gh-outage'), '2');
  const { publications, events } = await run();
  assert.equal(publications[0]!.outcome, 'merged');
  assert.equal(events.filter(({ event }) => event === 'github.waiting').length, 2);
});

// --- Tests and the end of the run

test('a new test goes through the same gate, and goes first when the gate names no cause', async (t) => {
  const good = await (await scenario(t, { issues: 1, writesTest: true })).run();
  assert.deepEqual(good.statuses, ['accepted', 'accepted'], JSON.stringify(good.state.issues, null, 1));
  assert.deepEqual(good.publications.map(({ outcome, issues }) => [outcome, issues.length]), [['merged', 1], ['merged', 1]], 'fixes do not wait for tests');
  assert.deepEqual(good.publications[1]!.closed, [], 'SonarQube is not asked about a test task');
  assert.match(good.report, /\*\*Merged:\*\* 1 fix and 1 test, all passed by SonarQube first/);

  const heads = new Set<string>();
  const bad = await (await scenario(t, {
    issues: 1,
    writesTest: true,
    // The second pull request holds the test.
    analyse: (head) => {
      heads.add(head);
      return [...heads][1] === head ? { commit: head, gate: 'ERROR', failed: ['new_duplicated_lines_density'] } : { commit: head, gate: 'OK' };
    },
  })).run();
  assert.deepEqual(bad.statuses, ['accepted', 'rejected']);
  assert.match(bad.state.issues[1]!.reason!, /Taken out again, because SonarQube did not pass it: new_duplicated_lines_density/);
  assert.equal(bad.publications[0]!.outcome, 'merged');
});

test('when the run ends before SonarQube answers, the pull request stays open and the report says so', async (t) => {
  const { run, base, control } = await scenario(t, { watchMs: 6000, analysisLimitMs: 60_000, analyse: () => undefined });
  const started = Date.now();
  const { publications, pulls, main, report } = await run();
  assert.ok(Date.now() - started < 30_000);
  assert.equal(publications[0]!.outcome, 'out of time');
  assert.equal(pulls[0]!.state, 'open');
  assert.equal(main, base);
  assert.equal(mergesIn(control), 0);
  assert.match(report, /was not merged, because the time ran out: The run was over/);
  assert.match(report, /\*\*Waiting for you:\*\* 2 fixes and 0 tests not merged, see https/);
});

// --- Whose repositories

test('a repository with another owner is refused before anything is sent', async (t) => {
  const others = ['validatorjs/validator.js', 'NaturalIntelligence/fast-xml-parser', 'yuvz-sudo-x/one', 'Yuvz-sudo/one', 'yuvz-sudo/../validatorjs/validator.js', 'yuvz-sudo/..', 'yuvz-sudo/', 'yuvz-sudo/one?x', 'yuvz-sudo/.-', 'yuvz-sudo/one/two', 'yuvz-sudo/one\n', 'yuvz-sudo/öne', 'yuvz-sudo', ''];
  const { control, clone, base, run } = await scenario(t, { repository: 'validatorjs/one' });
  const github = createGitHub({ command: [process.execPath, join(import.meta.dirname, 'fake-gh.ts'), control], remoteUrl: () => remotePath(control, REPOSITORY) });
  const [target] = loadTargets();
  for (const repository of others) {
    assert.throws(() => assertOwned(repository), /only repositories of yuvz-sudo/, repository);
    assert.throws(() => parseTargets(JSON.stringify([{ ...target, repository }])), /no valid "repository"/, repository);
    for (const call of [
      () => github.checkRepository(repository, 'main'),
      () => github.readBranch(repository, 'nightshift/x'),
      () => github.push(clone, repository, 'nightshift/x', base, 'main'),
      () => github.fetchBranch(clone, repository, 'main'),
      () => github.findPullRequest(repository, 'nightshift/x', 'main', base),
      () => github.createPullRequest(repository, 'nightshift/x', 'main', { title: 'x', body: 'x' }),
      () => github.readPullRequest(repository, 1),
      () => github.merge(repository, 1, base),
    ]) await assert.rejects(call(), /only repositories of yuvz-sudo/, repository);
  }
  const { state } = await run();
  assert.match(state.skipped[0]!.reason, /only repositories of yuvz-sudo/);
  assert.equal(readCalls(control).length, 0);
  assert.equal(branchHead(control, REPOSITORY, 'nightshift/x'), undefined);
  for (const name of ['validator.js', 'Paytm-Hackathon', '_', '.a', '-9-']) assert.doesNotThrow(() => assertOwned(`yuvz-sudo/${name}`), name);
});

test('the default branch is never pushed to, and a clone that redirects addresses is refused', async (t) => {
  const { control, clone, base } = await scenario(t);
  const github = createGitHub({ command: [process.execPath, join(import.meta.dirname, 'fake-gh.ts'), control], remoteUrl: (repository) => remotePath(control, repository) });
  for (const branch of ['main', 'other']) await assert.rejects(github.push(clone, REPOSITORY, branch, base, 'main'), /is refused/);
  git(clone, 'config', 'url.https://original.invalid/.insteadOf', control);
  await assert.rejects(github.push(clone, REPOSITORY, 'nightshift/x', base, 'main'), /could send a push elsewhere/);
});

test('only the forks are merged by the crew, and every target names its repository', () => {
  assert.deepEqual(loadTargets().map(({ repository, mergeWhenPassed }) => [repository, mergeWhenPassed]), [
    ['yuvz-sudo/Paytm-Hackathon', false], ['yuvz-sudo/fast-xml-parser', true], ['yuvz-sudo/validator.js', true],
  ]);
  const [target] = loadTargets();
  assert.throws(() => parseTargets(JSON.stringify([{ ...target, mergeWhenPassed: undefined }])), /mergeWhenPassed/);
});

test('a GitHub token in the environment reaches neither the fixer, the checks nor a file', async (t) => {
  const token = `ghp_${'a1B2'.repeat(9)}`;
  process.env.GH_TOKEN = token;
  t.after(() => delete process.env.GH_TOKEN);
  const { root, run, control, clone } = await scenario(t, { issues: 1 });
  writeFileSync(join(clone, 'check.mjs'), `import './src/a.js';\nimport { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(join(control, 'check-env'))}, Object.keys(process.env).join(' '));\n`);
  git(clone, 'commit', '-qam', 'Record the environment');
  git(clone, 'push', '-q', remotePath(control, REPOSITORY), 'main');
  assert.equal((await run()).publications[0]!.outcome, 'merged');
  const [launch] = readLedger(join(control, 'launches.jsonl')).map((line) => JSON.parse(line) as Launch);
  assert.ok(!launch!.envNames.some((name) => /^(?:GH|GITHUB)_/.test(name)), launch!.envNames.join(' '));
  assert.doesNotMatch(readFileSync(join(control, 'check-env'), 'utf8'), /\b(?:GH|GITHUB)_/);
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) assert.ok(!readFileSync(join(entry.parentPath, entry.name), 'utf8').includes(token), entry.name);
  }
});

// --- SIGKILL

for (const [moment, step] of [['after-push', 'pushing'], ['after-open', 'opening'], ['after-merge', 'merging']] as const) {
  test(`killed ${moment.replace('-', ' the ')}: the restart opens no second pull request and merges only once`, async (t) => {
    const { control, setup, inspect, remote, base } = await scenario(t);
    const hang = join(control, `hang-${moment}`);
    writeFileSync(hang, '');
    const start = () => {
      const child = spawn(process.execPath, [join(import.meta.dirname, 'real-crew-child.ts')], { stdio: ['pipe', 'ignore', 'pipe'] });
      child.stdin.end(JSON.stringify(setup));
      t.after(() => child.kill('SIGKILL'));
      let stderr = '';
      child.stderr.on('data', (chunk) => (stderr += String(chunk)));
      return { child, exited: once(child, 'exit'), stderr: () => stderr };
    };
    const first = start();
    for (const deadline = Date.now() + 30_000; !existsSync(join(control, 'reached')); await sleep(20)) assert.ok(Date.now() < deadline, `never reached ${moment}. ${first.stderr()}`);
    first.child.kill('SIGKILL');
    await first.exited;
    const runDir = join(setup.runsDir, readdirSync(setup.runsDir).find((name) => name !== 'crew.lock')!);
    assert.equal(inspect(runDir).publications[0]!.step, step);
    rmSync(hang);

    const second = start();
    await second.exited;
    assert.equal(second.child.exitCode, 0, second.stderr());
    const { publications, pulls, statuses, main } = inspect(runDir);
    assert.deepEqual(statuses, ['accepted', 'accepted']);
    assert.deepEqual(publications.map(({ outcome }) => outcome), ['merged']);
    assert.equal(publications[0]!.mergeCommit, main);
    assert.equal(pulls.length, 1);
    assert.equal(opensIn(control), 1);
    assert.equal(mergesIn(control), 1);
    assert.equal(git(remote, 'rev-list', '--count', '--merges', `${base}..main`), '1');
  });
}
