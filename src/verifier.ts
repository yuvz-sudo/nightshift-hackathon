import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { IssueContext, Verdict, Verifier } from './agents.ts';
import { runCommand, type CommandResult } from './commands.ts';
import type { LogEvent } from './events.ts';
import { findViolation, parseJunit } from './evidence.ts';
import {
  addWorktree, applyPatch, branchExists, commitTree, createBranch, findIssueCommit, listFiles, openWorktree, removeWorktree,
  resetWorktree, resolveCommit, type Worktree,
} from './git.ts';
import type { ModelConfig } from './model.ts';
import { oneLine } from './planner.ts';
import { createReviewer } from './reviewer.ts';
import { redactSecrets } from './secrets.ts';
import type { IssueRecord } from './state.ts';
import { TargetUnusableError, type Check, type Target } from './targets.ts';
import { OUTAGE_DELAYS_MS } from './wait.ts';
import type { BaselineCheck, Workspace } from './workspace.ts';

const INSTALL_TIMEOUT_MS = 15 * 60 * 1000;
const CHECK_TIMEOUT_MS = 20 * 60 * 1000;

/** Vortex and `sonar analyze` need a paid plan, so nothing here can ask SonarQube about a local fix. */
export const NOT_CONFIRMED = 'not confirmed by SonarQube';

/** Settings a repository could use to give Tirion more access or other instructions. */
const TIRION_FILES = /(?:^|\/)(?:tirion-settings\.toml$|\.mcp\.json$|\.tirion\/|\.agents\/)/;

export interface VerifierConfig extends ModelConfig {
  /** Off only in tests: macOS cannot confine a command that already runs in a sandbox. */
  readonly confineChecks?: boolean;
  readonly outageDelaysMs?: readonly number[];
  readonly knownSecrets?: readonly string[];
}

interface CheckRun extends CommandResult {
  /** By test name. Only for checks with a JUnit report. */
  readonly tests?: ReadonlyMap<string, boolean>;
}

export function createVerifier(workspace: Workspace, config: VerifierConfig): Verifier {
  const review = createReviewer(config, config.outageDelaysMs ?? OUTAGE_DELAYS_MS);
  const confined = config.confineChecks ?? true;
  const ready = new Map<string, Worktree>();

  /** The end of a command's output, where the failure usually is. */
  const tail = (output: string) => oneLine(redactSecrets(output, config.knownSecrets).slice(-1500), 1500);

  async function runCheck(tree: Worktree, check: Check): Promise<CheckRun> {
    const cwd = join(tree.path, check.cwd ?? '');
    const report = check.junit === undefined ? undefined : join(cwd, check.junit);
    if (report) rmSync(report, { force: true });
    const result = await runCommand({ root: tree.path, cwd, command: check.command, timeoutMs: CHECK_TIMEOUT_MS, confined });
    return report ? { ...result, tests: existsSync(report) ? parseJunit(readFileSync(report, 'utf8')) : new Map() } : result;
  }

  async function install(tree: Worktree, target: Target): Promise<void> {
    for (const { command, cwd } of target.install) {
      const result = await runCommand({ root: tree.path, cwd: join(tree.path, cwd ?? ''), command, timeoutMs: INSTALL_TIMEOUT_MS, confined: false });
      if (result.exitCode !== 0) throw new TargetUnusableError(`"${command.join(' ')}" failed: ${tail(result.output)}`);
    }
  }

  async function runBaseline(tree: Worktree, target: Target): Promise<BaselineCheck[]> {
    const baseline: BaselineCheck[] = [];
    for (const check of target.checks) {
      const { exitCode, timedOut, durationMs, output, tests } = await runCheck(tree, check);
      if (timedOut) throw new TargetUnusableError(`The check "${check.name}" does not finish on untouched code.`);
      const names = (passed: boolean) => [...(tests ?? [])].filter(([, result]) => result === passed).map(([name]) => name);
      const passed = tests ? names(true).length > 0 : exitCode === 0;
      if (!passed && target.checks.length === 1) {
        throw new TargetUnusableError(`The check "${check.name}" fails on untouched code: ${tail(output)}`);
      }
      baseline.push({ name: check.name, passed, durationMs, ...(tests ? { passedTests: names(true), failedTests: names(false) } : {}) });
    }
    if (!baseline.some((check) => check.passed)) throw new TargetUnusableError('No check passes on untouched code.');
    return baseline;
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
      await createBranch(repo, workspace.branch, await resolveCommit(repo, `refs/heads/${target.defaultBranch}`));
    }
    // Nothing is committed on the branch before the baseline is saved.
    const base = await resolveCommit(repo, `refs/heads/${workspace.branch}`);
    const found =
      (await listFiles(repo, base)).find((file) => TIRION_FILES.test(file)) ??
      ['tirion-settings.toml', '.mcp.json', '.tirion', '.agents'].find((name) => existsSync(join(repo, name)));
    if (found) throw new TargetUnusableError(`The repository has its own Tirion settings (${found}), which could widen what the fixer may do.`);

    const tree = await checkout(repo, path, base, target);
    const baseline = await runBaseline(tree, target);
    workspace.savePrepared(projectKey, { base, baseline });
    log('target.baseline', {
      target: projectKey,
      base,
      checks: baseline.map(({ passedTests, ...check }) => ({ ...check, ...(passedTests ? { passedTests: passedTests.length } : {}) })),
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

  async function runChecks(tree: Worktree, target: Target, files: readonly string[], issue: IssueRecord, log: LogEvent): Promise<string | undefined> {
    const baseline = workspace.prepared(issue.target).baseline;
    const covers = (check: Check, file: string) => (check.paths ?? target.allowedPaths).some((path) => file.startsWith(path));
    const usable = target.checks.flatMap((check) => {
      const before = baseline.find((candidate) => candidate.name === check.name);
      return before?.passed && files.some((file) => covers(check, file)) ? [{ check, before }] : [];
    });
    const uncovered = files.find((file) => !usable.some(({ check }) => covers(check, file)));
    if (uncovered !== undefined) return `No check that passes on untouched code covers ${uncovered}.`;
    for (const { check, before } of usable) {
      const result = await runCheck(tree, check);
      const problem = compare(check, before, result);
      log('check.finished', { issue: issue.key, attempt: issue.attempts, check: check.name, passed: problem === undefined, durationMs: result.durationMs });
      if (problem) return problem;
    }
    return undefined;
  }

  async function verify(issue: IssueRecord, context: IssueContext): Promise<Verdict> {
    const target = workspace.target(issue.target);
    const repo = workspace.repo(issue.target);
    const tree = ready.get(issue.target);
    if (!tree) throw new Error(`Target ${issue.target} is not prepared.`);

    // The commit is the last thing a verification does, so finding one means it had been accepted.
    const existing = await findIssueCommit(repo, workspace.prepared(issue.target).base, workspace.branch, issue.key);
    if (existing) {
      context.log('issue.commit_found', { issue: issue.key, commit: existing });
      return { accepted: true, commit: existing, sonarqube: NOT_CONFIRMED };
    }

    const started = performance.now();
    const evidence = async () => {
      const patchPath = workspace.patchPath(issue.key, issue.attempts);
      if (!existsSync(patchPath)) return { problem: 'The saved diff is missing.' };
      if (readFileSync(patchPath, 'utf8') === '') return { problem: 'Nothing was changed.' };
      const head = await resolveCommit(repo, `refs/heads/${workspace.branch}`);
      await resetWorktree(tree, head);
      const applied = await applyPatch(tree, head, patchPath);
      const problem =
        findViolation(applied.files, applied.patch, target.allowedPaths, config.knownSecrets) ??
        (await runChecks(tree, target, applied.files.map((file) => file.path), issue, context.log));
      return problem === undefined ? { head, applied } : { problem };
    };
    const result = await evidence().finally(() => context.addTime('checking', performance.now() - started));
    if (result.problem !== undefined) return { accepted: false, reason: result.problem };

    const { approved, reason } = await review(issue, result.applied.patch, context);
    context.log('review.finished', { issue: issue.key, attempt: issue.attempts, approved, reason });
    if (!approved) return { accepted: false, reason: `The reviewer rejected it: ${reason}` };

    // The checked tree itself is committed, not whatever the checks left in the folder.
    const commit = await commitTree(repo, {
      branch: workspace.branch,
      parent: result.head,
      tree: result.applied.tree,
      key: issue.key,
      message: `Fix ${issue.rule} in ${issue.file}\n\n${oneLine(issue.message)}\n\nSonarQube issue ${issue.key}, ${NOT_CONFIRMED}.`,
    });
    context.log('issue.committed', { issue: issue.key, commit, branch: workspace.branch });
    return { accepted: true, commit, sonarqube: NOT_CONFIRMED };
  }

  return { prepareTarget, verify };
}
