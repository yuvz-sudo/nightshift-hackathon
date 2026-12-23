import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { FixRemover, IssueContext, TakeOutResult, Verdict, Verifier } from './agents.ts';
import { runCommand, type CommandResult } from './commands.ts';
import type { LogEvent } from './events.ts';
import { hashOf, isPlaceRun, readPythonCoverage, readV8Coverage, type Coverage } from './coverage.ts';
import { changedPlaces, findViolation, parseJunit } from './evidence.ts';
import {
  addWorktree, applyPatch, branchExists, commitTakenOut, commitTree, createBranch, findIssueCommit, isTakenOut, listFiles, listFixCommits, openWorktree,
  readFileAt, removeWorktree, resetWorktree, resolveCommit, resolveTree, revertCommits, type ChangedFile, type Worktree,
} from './git.ts';
import { isMechanical, mechanicalShape } from './mechanical.ts';
import type { ModelConfig } from './model.ts';
import { oneLine } from './planner.ts';
import { createReviewer } from './reviewer.ts';
import { redactSecrets } from './secrets.ts';
import type { IssueRecord } from './state.ts';
import { TargetUnusableError, type Check, type Target } from './targets.ts';
import { isProgressLine } from './text.ts';
import { OUTAGE_DELAYS_MS } from './wait.ts';
import type { BaselineCheck, Workspace } from './workspace.ts';

const INSTALL_TIMEOUT_MS = 15 * 60 * 1000;
const CHECK_TIMEOUT_MS = 20 * 60 * 1000;

/** Vortex and `sonar analyze` need a paid plan, so nothing here can ask SonarQube about a local fix. */
export const NOT_CONFIRMED = 'not confirmed by SonarQube';

export const COVERED = 'the tests run every changed place';
export const MECHANICAL = 'accepted as mechanical, not covered by tests';
const NOT_COVERED = 'not covered by tests';

/** Where a check's coverage goes, inside the checks worktree. */
const V8_FOLDER = '.nightshift-coverage';

/** Settings a repository could use to give Tirion more access or other instructions. */
const TIRION_FILES = /(?:^|\/)(?:tirion-settings\.toml$|\.mcp\.json$|\.tirion\/|\.agents\/)/;

export interface VerifierConfig extends ModelConfig {
  /** Defaults to `model`. */
  readonly reviewerModel?: string;
  /** Off only in tests: macOS cannot confine a command that already runs in a sandbox. */
  readonly confineChecks?: boolean;
  readonly outageDelaysMs?: readonly number[];
  readonly knownSecrets?: readonly string[];
  /** Gets the newest commit of the default branch from GitHub into the clone. Without it, the clone's own is used. */
  readonly fetchBase?: (clone: string, repository: string, branch: string, log: LogEvent) => Promise<string>;
}

interface CheckRun extends CommandResult {
  /** By test name. Only for checks with a JUnit report. */
  readonly tests?: ReadonlyMap<string, boolean>;
  /** The lines it ran. Empty for a check without coverage. */
  readonly coverage: Coverage;
}

const covers = (check: Check, target: Target, file: string) => (check.paths ?? target.allowedPaths).some((path) => file.startsWith(path));

/** The allowed folders where no check can show which lines it runs. */
function pathsWithoutTests(target: Target): string[] {
  const tested = target.checks.filter((check) => check.coverage).flatMap((check) => check.paths ?? target.allowedPaths);
  return target.allowedPaths.filter((path) => !tested.some((other) => path.startsWith(other)));
}

export function createVerifier(workspace: Workspace, config: VerifierConfig): Verifier & FixRemover {
  const review = createReviewer({ model: config.reviewerModel ?? config.model, env: config.env }, config.outageDelaysMs ?? OUTAGE_DELAYS_MS);
  const confined = config.confineChecks ?? true;
  const ready = new Map<string, Worktree>();

  /** The end of a command's output, where the failure usually is. Progress dots would push it out of the report. */
  const tail = (output: string) =>
    oneLine(redactSecrets(output, config.knownSecrets).split('\n').filter((line) => !isProgressLine(line)).join('\n').slice(-1500), 1500);

  async function runCheck(tree: Worktree, target: Target, check: Check): Promise<CheckRun> {
    const cwd = join(tree.path, check.cwd ?? '');
    const junit = check.junit === undefined ? undefined : join(cwd, check.junit);
    const v8Folder = join(tree.path, V8_FOLDER);
    const { coverage: source } = check;
    const pythonReport = source?.tool === 'coverage.py' ? join(cwd, source.report) : undefined;
    // Results of an earlier run must never count for this one.
    for (const path of [junit, v8Folder, pythonReport]) if (path) rmSync(path, { recursive: true, force: true });
    const env: Record<string, string> =
      source?.tool === 'v8' ? { NODE_V8_COVERAGE: v8Folder }
      : source ? { COVERAGE_FILE: join(cwd, '.nightshift-coverage-data'), COVERAGE_CORE: 'sysmon' }
      : {};
    const result = await runCommand({ root: tree.path, cwd, command: check.command, timeoutMs: CHECK_TIMEOUT_MS, confined, env });
    const isCovered = (file: string) => covers(check, target, file);
    const coverage =
      source?.tool === 'v8' ? readV8Coverage(v8Folder, tree.path, isCovered)
      : pythonReport ? readPythonCoverage(pythonReport, tree.path, check.cwd ?? '', isCovered)
      : {};
    rmSync(v8Folder, { recursive: true, force: true });
    return { ...result, coverage, ...(junit ? { tests: existsSync(junit) ? parseJunit(readFileSync(junit, 'utf8')) : new Map<string, boolean>() } : {}) };
  }

  /** Lines may count as run by one check when another does not run them. */
  function merge(all: readonly Coverage[]): Coverage {
    const merged: Record<string, Coverage[string]> = {};
    for (const [path, file] of all.flatMap((coverage) => Object.entries(coverage))) {
      const other = merged[path];
      merged[path] = other?.hash === file.hash ? { ...file, run: [...new Set([...other.run, ...file.run])] } : file;
    }
    return merged;
  }

  /** What the checks run on the integration branch as it is now, so line numbers fit the code being changed. */
  async function coverageAt(tree: Worktree, target: Target, head: string): Promise<Coverage> {
    const id = await resolveTree(workspace.repo(target.projectKey), head);
    const saved = workspace.readCoverage(id);
    if (saved) return saved;
    await resetWorktree(tree, head);
    const runs: Coverage[] = [];
    for (const check of target.checks) if (check.coverage) runs.push((await runCheck(tree, target, check)).coverage);
    const coverage = merge(runs);
    workspace.saveCoverage(id, coverage);
    return coverage;
  }

  async function install(tree: Worktree, target: Target): Promise<void> {
    for (const { command, cwd } of target.install) {
      const result = await runCommand({ root: tree.path, cwd: join(tree.path, cwd ?? ''), command, timeoutMs: INSTALL_TIMEOUT_MS, confined: false });
      if (result.exitCode !== 0) throw new TargetUnusableError(`"${command.join(' ')}" failed: ${tail(result.output)}`);
    }
  }

  async function runBaseline(tree: Worktree, target: Target): Promise<{ baseline: BaselineCheck[]; coverage: Coverage }> {
    const baseline: BaselineCheck[] = [];
    const runs: Coverage[] = [];
    for (const check of target.checks) {
      const { exitCode, timedOut, durationMs, output, tests, coverage } = await runCheck(tree, target, check);
      runs.push(coverage);
      if (timedOut) throw new TargetUnusableError(`The check "${check.name}" does not finish on untouched code.`);
      const names = (passed: boolean) => [...(tests ?? [])].filter(([, result]) => result === passed).map(([name]) => name);
      const passed = tests ? names(true).length > 0 : exitCode === 0;
      if (!passed && target.checks.length === 1) {
        throw new TargetUnusableError(`The check "${check.name}" fails on untouched code: ${tail(output)}`);
      }
      baseline.push({ name: check.name, passed, durationMs, ...(tests ? { passedTests: names(true), failedTests: names(false) } : {}) });
    }
    if (!baseline.some((check) => check.passed)) throw new TargetUnusableError('No check passes on untouched code.');
    return { baseline, coverage: merge(runs) };
  }

  async function checkout(repo: string, path: string, commit: string, target: Target): Promise<Worktree> {
    await removeWorktree(repo, path);
    const tree = await addWorktree(repo, path, commit);
    await install(tree, target);
    return tree;
  }

  async function prepareTarget(projectKey: string, log: LogEvent): Promise<void> {
    if (ready.has(projectKey)) return;
    const target = workspace.target(projectKey);
    const repo = workspace.repo(projectKey);
    const path = join(workspace.folder(projectKey), 'checks');

    if (workspace.readPrepared(projectKey)) {
      const head = await resolveCommit(repo, `refs/heads/${workspace.branch}`);
      ready.set(projectKey, existsSync(path) ? await openWorktree(path) : await checkout(repo, path, head, target));
      return;
    }

    log('target.preparing', { target: projectKey, branch: workspace.branch });
    if (!(await branchExists(repo, workspace.branch))) {
      // The clone's own branch can be behind, for example after the crew merged a pull request.
      const start = config.fetchBase && target.repository !== undefined
        ? await config.fetchBase(repo, target.repository, target.defaultBranch, log)
        : await resolveCommit(repo, `refs/heads/${target.defaultBranch}`);
      await createBranch(repo, workspace.branch, start);
    }
    // Nothing is committed on the branch before the baseline is saved.
    const base = await resolveCommit(repo, `refs/heads/${workspace.branch}`);
    const found =
      (await listFiles(repo, base)).find((file) => TIRION_FILES.test(file)) ??
      ['tirion-settings.toml', '.mcp.json', '.tirion', '.agents'].find((name) => existsSync(join(repo, name)));
    if (found) throw new TargetUnusableError(`The repository has its own Tirion settings (${found}), which could widen what the fixer may do.`);

    const tree = await checkout(repo, path, base, target);
    const { baseline, coverage } = await runBaseline(tree, target);
    workspace.saveCoverage(await resolveTree(repo, base), coverage);
    workspace.savePrepared(projectKey, { base, baseline });
    const measured = Object.values(coverage);
    log('target.baseline', {
      target: projectKey,
      base,
      checks: baseline.map(({ passedTests, ...check }) => ({ ...check, ...(passedTests ? { passedTests: passedTests.length } : {}) })),
      coverage: {
        files: measured.length,
        codeLines: measured.reduce((total, file) => total + file.code.length, 0),
        linesRun: measured.reduce((total, file) => total + file.run.length, 0),
      },
      withoutTests: pathsWithoutTests(target),
    });
    ready.set(projectKey, tree);
  }

  /** Why a check speaks against the fix, or undefined. */
  function compare(check: Check, before: BaselineCheck, now: CheckRun): string | undefined {
    if (now.timedOut) return `The check "${check.name}" did not finish.`;
    if (!now.tests) return now.exitCode === 0 ? undefined : `The check "${check.name}" fails: ${tail(now.output)}`;
    const broken = (before.passedTests ?? []).filter((name) => now.tests?.get(name) !== true);
    if (broken.length === 0) return undefined;
    return `${broken.length} tests of "${check.name}" that passed before no longer pass, such as ${broken.slice(0, 5).join(', ')}: ${tail(now.output)}`;
  }

  async function runChecks(tree: Worktree, target: Target, files: readonly string[], about: Record<string, unknown>, log: LogEvent): Promise<{ problem?: string; coverage: Coverage; rerun: readonly Check[] }> {
    const baseline = workspace.prepared(target.projectKey).baseline;
    const usable = target.checks.flatMap((check) => {
      const before = baseline.find((candidate) => candidate.name === check.name);
      return before?.passed && files.some((file) => covers(check, target, file)) ? [{ check, before }] : [];
    });
    const runs: Coverage[] = [];
    const rerun = usable.map(({ check }) => check);
    const unchecked = files.find((file) => !rerun.some((check) => covers(check, target, file)));
    if (unchecked !== undefined) return { problem: `No check that passes on untouched code covers ${unchecked}.`, coverage: {}, rerun };
    for (const { check, before } of usable) {
      const result = await runCheck(tree, target, check);
      runs.push(result.coverage);
      const problem = compare(check, before, result);
      log('check.finished', { ...about, check: check.name, passed: problem === undefined, durationMs: result.durationMs });
      if (problem) return { problem, coverage: {}, rerun };
    }
    return { coverage: merge(runs), rerun };
  }

  interface Proof {
    readonly evidence?: string;
    readonly problem?: string;
    readonly final?: boolean;
  }

  /** Whether the checks run what was changed, or else whether it is a change that needs no test. */
  async function prove(tree: Worktree, head: string, patch: string, files: readonly ChangedFile[], before: Coverage, after: Coverage, issue: IssueRecord): Promise<Proof> {
    const repo = workspace.repo(issue.target);
    const texts = new Map<string, { old: string | undefined; now: string }>();
    for (const { path } of files) texts.set(path, { old: await readFileAt(repo, head, path), now: readFileSync(join(tree.path, path), 'utf8') });
    /** Coverage of exactly this text, never of an earlier version with other line numbers. */
    const matching = (coverage: Coverage, path: string, text: string | undefined) => {
      const file = coverage[path];
      return text !== undefined && file?.hash === hashOf(text) ? file : undefined;
    };
    const places = changedPlaces(patch);
    const missed = places.filter((place) => {
      const text = texts.get(place.path);
      return !text || !isPlaceRun(place, matching(before, place.path, text.old), matching(after, place.path, text.now));
    });
    if (places.length > 0 && missed.length === 0) return { evidence: COVERED };
    if ([...texts].every(([path, { old, now }]) => old !== undefined && isMechanical(issue.rule, path, old, now))) return { evidence: MECHANICAL };
    const [first] = missed;
    const where = first ? `: ${first.path} line ${first.removed[0] ?? first.added[0]}` : '';
    const shape = mechanicalShape(issue.rule);
    // Another try cannot add a test. It can only help where one shape of the fix needs none.
    if (shape === undefined) return { problem: `${NOT_COVERED}${where}`, final: true };
    return { problem: `${NOT_COVERED}${where}. Without a test, the only change accepted for this rule is ${shape}, with every other character left as it was.` };
  }

  async function verify(issue: IssueRecord, context: IssueContext): Promise<Verdict> {
    const target = workspace.target(issue.target);
    const repo = workspace.repo(issue.target);
    const tree = ready.get(issue.target);
    if (!tree) throw new Error(`Target ${issue.target} is not prepared.`);

    // The commit is the last thing a verification does, so finding one means it had been accepted.
    const existing = await findIssueCommit(repo, workspace.prepared(issue.target).base, workspace.branch, issue.key);
    if (existing) {
      context.log('issue.commit_found', { issue: issue.key, ...existing });
      return { accepted: true, ...existing, sonarqube: NOT_CONFIRMED };
    }

    const started = performance.now();
    const judge = async () => {
      const patchPath = workspace.patchPath(issue.key, issue.attempts);
      if (!existsSync(patchPath)) return { problem: 'The saved diff is missing.' };
      if (readFileSync(patchPath, 'utf8') === '') return { problem: 'Nothing was changed.' };
      const head = await resolveCommit(repo, `refs/heads/${workspace.branch}`);
      const before = await coverageAt(tree, target, head);
      await resetWorktree(tree, head);
      const applied = await applyPatch(tree, head, patchPath);
      const violation = findViolation(applied.files, applied.patch, target.allowedPaths, config.knownSecrets);
      if (violation !== undefined) return { problem: violation };
      const { problem, coverage, rerun } = await runChecks(tree, target, applied.files.map((file) => file.path), { issue: issue.key, attempt: issue.attempts }, context.log);
      if (problem !== undefined) return { problem };
      const proof = await prove(tree, head, applied.patch, applied.files, before, coverage, issue);
      context.log('coverage.judged', { issue: issue.key, attempt: issue.attempts, ...proof });
      if (proof.evidence === undefined) return { problem: proof.problem ?? NOT_COVERED, final: proof.final };
      const kept = Object.fromEntries(Object.entries(before).filter(([path]) => !rerun.some((check) => check.coverage && covers(check, target, path))));
      const files = await Promise.all(applied.files.map(async ({ path }) => ({ path, text: (await readFileAt(repo, head, path)) ?? '' })));
      return { head, applied, evidence: proof.evidence, files, coverage: { ...kept, ...coverage } };
    };
    const result = await judge().finally(() => context.addTime('checking', performance.now() - started));
    if (result.problem !== undefined) return { accepted: false, reason: result.problem, ...(result.final ? { final: true } : {}) };

    const { approved, reason, ...explanation } = await review(issue, { patch: result.applied.patch, before: result.files }, context);
    context.log('review.finished', { issue: issue.key, attempt: issue.attempts, approved, reason, ...explanation });
    if (!approved) return { accepted: false, reason: `The reviewer rejected it: ${reason}` };

    // First, so the next issue finds the coverage of the code it starts from.
    workspace.saveCoverage(result.applied.tree, result.coverage);
    // The checked tree itself is committed, not whatever the checks left in the folder.
    const commit = await commitTree(repo, {
      branch: workspace.branch,
      parent: result.head,
      tree: result.applied.tree,
      key: issue.key,
      evidence: result.evidence,
      message: `Fix ${issue.rule} in ${issue.file}\n\n${oneLine(issue.message)}\n\nSonarQube issue ${issue.key}, ${NOT_CONFIRMED}.`,
    });
    context.log('issue.committed', { issue: issue.key, commit, branch: workspace.branch });
    return { accepted: true, commit, sonarqube: NOT_CONFIRMED, evidence: result.evidence };
  }

  async function takeOut(projectKey: string, head: string, keys: readonly string[], log: LogEvent): Promise<TakeOutResult> {
    await prepareTarget(projectKey, log);
    const target = workspace.target(projectKey);
    const repo = workspace.repo(projectKey);
    const tree = ready.get(projectKey)!;
    const now = await resolveCommit(repo, `refs/heads/${workspace.branch}`);
    if (now !== head) {
      // The commit is the last thing done here, so finding it means the checks had passed.
      return (await isTakenOut(repo, now, head, keys)) ? { head: now } : { problem: 'The integration branch is not where it was left.' };
    }
    const commits = (await listFixCommits(repo, workspace.prepared(projectKey).base, head)).filter(({ key }) => keys.includes(key)).map(({ commit }) => commit);
    await resetWorktree(tree, head);
    const reverted = commits.length === keys.length ? await revertCommits(tree, head, commits.toReversed()) : undefined;
    if (!reverted) return { problem: 'A later fix changed the same lines, so the fixes cannot be taken out by themselves.' };
    const { problem } = await runChecks(tree, target, reverted.files.map((file) => file.path), { takenOut: keys }, log);
    if (problem !== undefined) return { problem: `Without the fixes, ${problem}` };
    const message = `Take out ${keys.length === 1 ? 'a fix' : `${keys.length} fixes`} that SonarQube did not pass`;
    return { head: await commitTakenOut(repo, { branch: workspace.branch, parent: head, tree: reverted.tree, keys, message }) };
  }

  return { prepareTarget, verify, takeOut };
}
