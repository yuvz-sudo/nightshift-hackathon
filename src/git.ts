import { execFile } from 'node:child_process';
import { existsSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { programPath } from './programs.ts';

const run = promisify(execFile);

/** Nothing from the target repository may run or change what these commands do. */
const SAFE_CONFIG = [
  'core.hooksPath=/dev/null',
  'core.fsmonitor=false',
  'core.autocrlf=false',
  'commit.gpgSign=false',
  'gc.auto=0',
  'user.name=Nightshift crew',
  'user.email=nightshift@localhost',
].flatMap((setting) => ['-c', setting]);

const ISSUE_TRAILER = 'Nightshift-Issue';
const EVIDENCE_TRAILER = 'Nightshift-Evidence';
const TAKEN_OUT_TRAILER = 'Nightshift-Taken-Out';

export interface ChangedFile {
  readonly path: string;
  /** Git's letter: `A` added, `M` modified, `D` deleted, `T` type changed. */
  readonly status: string;
  readonly added: number;
  readonly removed: number;
  readonly binary: boolean;
  /** A link, a submodule, or a changed file mode. */
  readonly specialMode: boolean;
}

export interface Diff {
  /** Applies with `git apply`. */
  readonly patch: string;
  readonly files: readonly ChangedFile[];
}

/**
 * A worktree together with its git directory. Commands name both, so a `.git` file that was edited
 * inside the worktree has no effect.
 */
export interface Worktree {
  readonly path: string;
  readonly gitDir: string;
}

export interface GitOptions {
  /** Added to the few variables git gets. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs?: number;
}

export async function git(args: readonly string[], cwd?: string, { env = {}, timeoutMs = 0 }: GitOptions = {}): Promise<string> {
  try {
    const { stdout } = await run(programPath('git'), [...SAFE_CONFIG, ...args], {
      cwd,
      maxBuffer: 64 * 1024 * 1024,
      timeout: timeoutMs,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0' },
    });
    return stdout;
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.trim();
    throw new Error(`git failed: ${stderr || (error as Error).message}`, { cause: error });
  }
}

const inTree = (tree: Worktree, args: readonly string[]) =>
  git([`--git-dir=${tree.gitDir}`, `--work-tree=${tree.path}`, ...args], tree.path);

export async function resolveCommit(repo: string, ref: string): Promise<string> {
  return (await git(['-C', repo, 'rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`])).trim();
}

/** The id of a commit's content. */
export async function resolveTree(repo: string, commit: string): Promise<string> {
  return (await git(['-C', repo, 'rev-parse', '--verify', '--end-of-options', `${commit}^{tree}`])).trim();
}

export async function branchExists(repo: string, branch: string): Promise<boolean> {
  return (await git(['-C', repo, 'for-each-ref', '--format=%(refname)', `refs/heads/${branch}`])).trim() === `refs/heads/${branch}`;
}

/** Creates the branch without checking it out. Fails if it exists. */
export async function createBranch(repo: string, branch: string, commit: string): Promise<void> {
  await git(['-C', repo, 'update-ref', `refs/heads/${branch}`, commit, '0'.repeat(40)]);
}

/** Every checkout of the repository, the main clone included, by real path. */
export async function listWorktrees(repo: string): Promise<string[]> {
  const listing = await git(['-C', repo, 'worktree', 'list', '--porcelain', '-z']);
  return listing
    .split('\0')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice('worktree '.length))
    .map((path) => (existsSync(path) ? realpathSync(path) : path));
}

export async function addWorktree(repo: string, path: string, commit: string): Promise<Worktree> {
  await git(['-C', repo, 'worktree', 'add', '--quiet', '--detach', path, commit]);
  return openWorktree(path);
}

/** Only for a worktree whose `.git` file no fixer could edit. */
export async function openWorktree(path: string): Promise<Worktree> {
  return { path: realpathSync(path), gitDir: (await git(['-C', path, 'rev-parse', '--absolute-git-dir'])).trim() };
}

export async function removeWorktree(repo: string, path: string): Promise<void> {
  rmSync(path, { recursive: true, force: true });
  await git(['-C', repo, 'worktree', 'prune']);
}

/** Puts a worktree back to `commit`. Ignored files, such as installed packages, stay. */
export async function resetWorktree(tree: Worktree, commit: string): Promise<void> {
  // Left behind when a crash interrupted git. Nothing else uses this worktree.
  rmSync(join(tree.gitDir, 'index.lock'), { force: true });
  await inTree(tree, ['reset', '--quiet', '--hard', commit]);
  await inTree(tree, ['clean', '--quiet', '-ffd']);
}

/** Everything that differs from `commit`, new files included. Ignored files are left out. */
export async function diffWorktree(tree: Worktree, commit: string): Promise<Diff> {
  await inTree(tree, ['add', '--all', '.']);
  return diffTrees(tree, commit, (await inTree(tree, ['write-tree'])).trim());
}

async function diffTrees(tree: Worktree, from: string, to: string): Promise<Diff> {
  const diff = (args: readonly string[]) =>
    inTree(tree, ['diff-tree', '-r', '--no-renames', '--no-ext-diff', '--no-textconv', ...args, from, to]);
  const patch = await diff(['-p', '--binary']);
  const sizes = new Map(
    (await diff(['--numstat', '-z'])).split('\0').filter(Boolean).map((entry) => {
      const [added = '', removed = '', ...path] = entry.split('\t');
      return [path.join('\t'), { added, removed }] as const;
    }),
  );
  // Pairs of `:<old mode> <new mode> <old id> <new id> <status>` and the path.
  const raw = (await diff(['--raw', '-z'])).split('\0');
  const files: ChangedFile[] = [];
  for (let index = 0; index + 1 < raw.length; index += 2) {
    const [oldMode = '', newMode = '', , , status = ''] = raw[index]!.slice(1).split(' ');
    const path = raw[index + 1]!;
    const size = sizes.get(path);
    const binary = size?.added === '-';
    const expectedMode = status === 'A' ? '100644' : oldMode;
    files.push({
      path,
      status,
      added: binary ? 0 : Number(size?.added ?? 0),
      removed: binary ? 0 : Number(size?.removed ?? 0),
      binary,
      specialMode: status !== 'D' && (newMode !== expectedMode || !newMode.startsWith('100')),
    });
  }
  return { patch, files };
}

/** Applies a saved patch to a clean worktree at `commit`. Returns the resulting tree and what changed. */
export async function applyPatch(tree: Worktree, commit: string, patchPath: string): Promise<Diff & { readonly tree: string }> {
  await inTree(tree, ['apply', '--index', '--binary', '--whitespace=nowarn', patchPath]);
  const id = (await inTree(tree, ['write-tree'])).trim();
  return { tree: id, ...(await diffTrees(tree, commit, id)) };
}

export interface FoundCommit {
  readonly commit: string;
  readonly evidence?: string;
}

/** The commit an earlier attempt already made for this issue, if any. */
export async function findIssueCommit(repo: string, base: string, branch: string, key: string): Promise<FoundCommit | undefined> {
  const format = `--format=%H%x1f%(trailers:key=${ISSUE_TRAILER},valueonly)%x1f%(trailers:key=${EVIDENCE_TRAILER},valueonly)`;
  const log = await git(['-C', repo, 'log', '-z', format, `${base}..refs/heads/${branch}`]);
  for (const entry of log.split('\0')) {
    const [commit = '', keys = '', evidence = ''] = entry.split('\x1f').map((part) => part.trim());
    if (keys.split('\n').some((value) => value.trim() === key)) return { commit, ...(evidence ? { evidence } : {}) };
  }
  return undefined;
}

export interface ListedCommit {
  readonly commit: string;
  /** The issue it fixes. */
  readonly key: string;
  readonly subject: string;
}

/** The crew's fixes between two commits, oldest first. With `path`, only those that changed that file. */
export async function listFixCommits(repo: string, base: string, head: string, path?: string): Promise<ListedCommit[]> {
  const format = `--format=%H%x1f%(trailers:key=${ISSUE_TRAILER},valueonly)%x1f%s`;
  const log = await git(['--literal-pathspecs', '-C', repo, 'log', '--reverse', '-z', format, `${base}..${head}`, ...(path === undefined ? [] : ['--', path])]);
  return log.split('\0').filter(Boolean).flatMap((entry) => {
    const [commit = '', key = '', subject = ''] = entry.split('\x1f').map((part) => part.trim());
    return key === '' ? [] : [{ commit, key, subject }];
  });
}

/** What changed in one file between two commits, without context lines. */
export function diffFile(repo: string, from: string, to: string, path: string): Promise<string> {
  return git(['--literal-pathspecs', '-C', repo, 'diff-tree', '-r', '-p', '-U0', '--no-renames', '--no-ext-diff', '--no-textconv', from, to, '--', path]);
}

export interface FixCommit {
  readonly branch: string;
  readonly parent: string;
  readonly tree: string;
  readonly key: string;
  readonly evidence: string;
  readonly message: string;
}

/** Commits a tree on the branch without a checkout. The branch moves only if it is still at `parent`. */
export async function commitTree(repo: string, { branch, parent, tree, key, evidence, message }: FixCommit): Promise<string> {
  const trailers = `${ISSUE_TRAILER}: ${key}\n${EVIDENCE_TRAILER}: ${evidence}`;
  const commit = (await git(['-C', repo, 'commit-tree', tree, '-p', parent, '-m', message, '-m', trailers])).trim();
  await git(['-C', repo, 'update-ref', `refs/heads/${branch}`, commit, parent]);
  return commit;
}

/** Undoes commits, given newest first, in a clean worktree at `head`. Returns undefined when a later change stands in the way. */
export async function revertCommits(tree: Worktree, head: string, commits: readonly string[]): Promise<(Diff & { readonly tree: string }) | undefined> {
  try {
    await inTree(tree, ['revert', '--no-commit', ...commits]);
  } catch {
    await resetWorktree(tree, head);
    return undefined;
  }
  const id = (await inTree(tree, ['write-tree'])).trim();
  return { tree: id, ...(await diffTrees(tree, head, id)) };
}

/** Commits a tree that no longer has the fixes of `keys`. */
export async function commitTakenOut(repo: string, { branch, parent, tree, keys, message }: Pick<FixCommit, 'branch' | 'parent' | 'tree' | 'message'> & { readonly keys: readonly string[] }): Promise<string> {
  const commit = (await git(['-C', repo, 'commit-tree', tree, '-p', parent, '-m', message, '-m', `${TAKEN_OUT_TRAILER}: ${keys.join(' ')}`])).trim();
  await git(['-C', repo, 'update-ref', `refs/heads/${branch}`, commit, parent]);
  return commit;
}

/** Whether `commit` is the one `commitTakenOut` made on `parent` for exactly these keys. */
export async function isTakenOut(repo: string, commit: string, parent: string, keys: readonly string[]): Promise<boolean> {
  const log = await git(['-C', repo, 'log', '-1', `--format=%P%x1f%(trailers:key=${TAKEN_OUT_TRAILER},valueonly)`, commit]);
  const [parents = '', taken = ''] = log.split('\x1f').map((part) => part.trim());
  return parents === parent && taken === keys.join(' ');
}

/** The commits that last changed these lines of a file. */
export async function blameLines(repo: string, commit: string, path: string, first: number, last: number): Promise<Set<string>> {
  const blame = await git(['--literal-pathspecs', '-C', repo, 'blame', '--porcelain', '-L', `${first},${last}`, commit, '--', path]);
  return new Set([...blame.matchAll(/^([0-9a-f]{40}) \d/gm)].map((match) => match[1]!));
}

/** A file as it was at `commit`, or undefined when it did not exist. */
export async function readFileAt(repo: string, commit: string, path: string): Promise<string | undefined> {
  const listed = await git(['-C', repo, 'ls-tree', '-z', '--name-only', commit, '--', path]);
  return listed === '' ? undefined : git(['-C', repo, 'cat-file', 'blob', `${commit}:${path}`]);
}

export async function listFiles(repo: string, commit: string): Promise<string[]> {
  return (await git(['-C', repo, 'ls-tree', '-r', '-z', '--name-only', commit])).split('\0').filter(Boolean);
}
