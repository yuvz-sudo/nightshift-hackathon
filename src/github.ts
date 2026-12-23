// Everything the crew does on GitHub. `gh` holds the sign-in: this code never reads, logs or passes on its token.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import type { LogEvent } from './events.ts';
import { git, resolveCommit } from './git.ts';
import { programPath } from './programs.ts';
import { redactSecrets } from './secrets.ts';

/** Two targets are forks. Nothing may ever reach the original projects, so no other owner is accepted. */
const OWNER = 'yuvz-sudo';
const GH_TIMEOUT_MS = 60_000;
const GIT_TIMEOUT_MS = 5 * 60_000;

/** About half an hour in total. After that the crew goes on with other work. */
export const GITHUB_DELAYS_MS: readonly number[] = [10_000, 30_000, 60_000, 120_000, 300_000, 600_000, 600_000];

const run = promisify(execFile);

const WORD_CHARACTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_';

/** The name may have letters, digits, `_`, `.` and `-`, but not only dots and dashes: `..` would lead to another path. */
export function isOwned(repository: string): boolean {
  if (!repository.startsWith(`${OWNER}/`)) return false;
  const name = [...repository.slice(OWNER.length + 1)];
  const isWord = (character: string) => WORD_CHARACTERS.includes(character);
  return name.some(isWord) && name.every((character) => isWord(character) || character === '.' || character === '-');
}

/** Called again right before every command, not only when the settings are read. */
export function assertOwned(repository: string): void {
  if (!isOwned(repository)) throw new GitHubError(`The repository ${repository} is refused: only repositories of ${OWNER} may be used.`);
}

export class GitHubError extends Error {
  /** Waiting can help. */
  readonly temporary: boolean;
  readonly status: number | undefined;

  constructor(message: string, { temporary = false, status }: { temporary?: boolean; status?: number | undefined } = {}) {
    super(message);
    this.temporary = temporary;
    this.status = status;
  }
}

export interface PullRequest {
  readonly number: number;
  readonly url: string;
  readonly open: boolean;
  /** The newest commit of its branch. */
  readonly head: string;
  /** Only once merged. */
  readonly mergeCommit?: string;
}

export interface GitHub {
  /** Throws unless `gh` is signed in. */
  checkSignIn(): Promise<void>;
  /** Throws unless this very repository exists with this default branch. A renamed one would lead elsewhere. */
  checkRepository(repository: string, defaultBranch: string): Promise<void>;
  /** The commit a branch is at on GitHub, or undefined when there is no such branch. */
  readBranch(repository: string, branch: string): Promise<string | undefined>;
  /** Never forced, and never to the default branch. */
  push(clone: string, repository: string, branch: string, commit: string, defaultBranch: string): Promise<void>;
  /** The open pull request from `branch` into `base`, or else a closed or merged one of exactly `head`. */
  findPullRequest(repository: string, branch: string, base: string, head: string): Promise<PullRequest | undefined>;
  createPullRequest(repository: string, branch: string, base: string, text: { title: string; body: string }): Promise<PullRequest>;
  readPullRequest(repository: string, number: number): Promise<PullRequest>;
  /** GitHub refuses it when the branch is no longer at `head`. Returns the merge commit. */
  merge(repository: string, number: number, head: string): Promise<string>;
  /** Fetches a branch into the clone without touching its own branches. Returns its commit. */
  fetchBranch(clone: string, repository: string, branch: string): Promise<string>;
}

export interface GitHubConfig {
  /** How to start `gh`. Tests put a stand-in here. */
  readonly command?: readonly string[];
  readonly remoteUrl?: (repository: string) => string;
}

/** Repeats a call for as long as waiting can help and `delaysMs` lasts. */
export async function withRetries<T>(delaysMs: readonly number[], log: LogEvent, call: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (error) {
      const delayMs = delaysMs[attempt];
      if (!(error instanceof GitHubError) || !error.temporary || delayMs === undefined) throw error;
      log('github.waiting', { problem: error.message, attempt: attempt + 1, delayMs });
      await sleep(delayMs);
    }
  }
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const field = (value: unknown, ...names: string[]): unknown => names.reduce<unknown>((at, name) => (isObject(at) ? at[name] : undefined), value);
const isCommit = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);

/** Only what `gh` needs to find its own sign-in. */
function ghEnvironment(): Record<string, string | undefined> {
  const { PATH, HOME, USER, XDG_CONFIG_HOME, GH_CONFIG_DIR } = process.env;
  return { PATH, HOME, USER, XDG_CONFIG_HOME, GH_CONFIG_DIR, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' };
}

export function createGitHub({ command, remoteUrl = (repository) => `https://github.com/${repository}.git` }: GitHubConfig = {}): GitHub {
  const gh = () => command ?? [programPath('gh')];

  async function callGh(args: readonly string[]): Promise<string> {
    const [program = '', ...first] = gh();
    try {
      const { stdout } = await run(program, [...first, ...args], { env: ghEnvironment(), timeout: GH_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 });
      return stdout;
    } catch (error) {
      const { stderr = '', stdout = '', code, killed } = error as { stderr?: string; stdout?: string; code?: unknown; killed?: boolean };
      const text = redactSecrets(stderr.trim()) || 'no reason given';
      const status = Number(/\(HTTP (\d{3})\)/.exec(stderr)?.[1]) || undefined;
      const limited = /rate limit|secondary rate/i.test(stderr) || /Base branch was modified/i.test(stdout + stderr);
      // Exit code 4 means that nobody is signed in. Without an HTTP status, GitHub was not reached.
      const temporary = killed === true || limited || (status === undefined ? code === 1 : status === 429 || status >= 500);
      throw new GitHubError(`gh failed: ${text}`, { temporary, status });
    }
  }

  /** Every call names the repository in its path, so `gh` never picks one, such as the parent of a fork. */
  async function api(method: 'GET' | 'POST' | 'PUT', repository: string, path: string, fields: Readonly<Record<string, string>> = {}): Promise<unknown> {
    assertOwned(repository);
    const values = Object.entries(fields).flatMap(([name, value]) => ['--raw-field', `${name}=${value}`]);
    const output = await callGh(['api', '--hostname', 'github.com', '--method', method, `repos/${repository}${path}`, ...values]);
    try {
      return JSON.parse(output) as unknown;
    } catch {
      throw new GitHubError('GitHub did not answer with JSON.', { temporary: method === 'GET' });
    }
  }

  function parsePullRequest(raw: unknown, repository: string): PullRequest {
    const [number, url, head, mergeCommit] = [field(raw, 'number'), field(raw, 'html_url'), field(raw, 'head', 'sha'), field(raw, 'merge_commit_sha')];
    if (typeof number !== 'number' || typeof url !== 'string' || !isCommit(head)) throw new GitHubError('GitHub described a pull request in an unexpected format.');
    if (field(raw, 'base', 'repo', 'full_name') !== repository || field(raw, 'head', 'repo', 'full_name') !== repository) {
      throw new GitHubError(`Pull request ${number} is not from ${repository} into itself.`);
    }
    const merged = typeof field(raw, 'merged_at') === 'string' && isCommit(mergeCommit);
    return { number, url, head, open: field(raw, 'state') === 'open', ...(merged ? { mergeCommit } : {}) };
  }

  /** Git without the user's or the system's settings, which could send an address elsewhere. `gh` answers for the sign-in. */
  async function remoteGit(clone: string, repository: string, args: (url: string) => readonly string[]): Promise<string> {
    assertOwned(repository);
    const settings = await git(['-C', clone, 'config', '--local', '--name-only', '--list']);
    if (/^(?:url|include|includeif|http|credential)\./im.test(settings)) {
      throw new GitHubError('The clone has its own url, include, http or credential settings, which could send a push elsewhere.');
    }
    const helper = `!${gh().map((part) => `'${part.replaceAll("'", `'\\''`)}'`).join(' ')} auth git-credential`;
    try {
      return await git(['-C', clone, '-c', 'credential.helper=', '-c', `credential.helper=${helper}`, ...args(remoteUrl(repository))], undefined, {
        env: { ...ghEnvironment(), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
        timeoutMs: GIT_TIMEOUT_MS,
      });
    } catch (error) {
      const text = redactSecrets(error instanceof Error ? error.message : String(error));
      const refused = /rejected|denied|\b40[134]\b|not found/i.test(text);
      throw new GitHubError(text, { temporary: !refused && /resolve host|unable to access|timed? ?out|connect|early EOF|RPC failed|hung up|\b5\d\d\b/i.test(text) });
    }
  }

  return {
    async checkSignIn() {
      try {
        await callGh(['auth', 'status', '--hostname', 'github.com']);
      } catch (error) {
        throw new Error('GitHub cannot be used. Check that `gh auth status` works.', { cause: error });
      }
    },

    async checkRepository(repository, defaultBranch) {
      const answer = await api('GET', repository, '');
      if (field(answer, 'full_name') !== repository) throw new GitHubError(`GitHub answers for ${repository} with another repository.`);
      if (field(answer, 'default_branch') !== defaultBranch) throw new GitHubError(`The default branch of ${repository} is not ${defaultBranch}.`);
    },

    async readBranch(repository, branch) {
      try {
        const commit = field(await api('GET', repository, `/git/ref/heads/${branch}`), 'object', 'sha');
        if (!isCommit(commit)) throw new GitHubError('GitHub described a branch in an unexpected format.');
        return commit;
      } catch (error) {
        if (error instanceof GitHubError && error.status === 404) return undefined;
        throw error;
      }
    },

    async push(clone, repository, branch, commit, defaultBranch) {
      if (!branch.startsWith('nightshift/') || branch === defaultBranch || !isCommit(commit)) throw new GitHubError(`Pushing to ${branch} is refused.`);
      await remoteGit(clone, repository, (url) => ['push', '--quiet', '--no-follow-tags', url, `${commit}:refs/heads/${branch}`]);
    },

    async findPullRequest(repository, branch, base, head) {
      const query = new URLSearchParams({ state: 'all', head: `${OWNER}:${branch}`, base, per_page: '100' }).toString();
      const answer = await api('GET', repository, `/pulls?${query}`);
      if (!Array.isArray(answer)) throw new GitHubError('GitHub listed pull requests in an unexpected format.');
      // GitHub ignores a filter it cannot read, so the branch is compared again.
      const found = answer.filter((raw) => field(raw, 'head', 'ref') === branch && field(raw, 'base', 'ref') === base).map((raw) => parsePullRequest(raw, repository));
      return found.find((pullRequest) => pullRequest.open) ?? found.find((pullRequest) => pullRequest.head === head);
    },

    async createPullRequest(repository, branch, base, { title, body }) {
      return parsePullRequest(await api('POST', repository, '/pulls', { title, body, base, head: branch }), repository);
    },

    async readPullRequest(repository, number) {
      return parsePullRequest(await api('GET', repository, `/pulls/${number}`), repository);
    },

    async merge(repository, number, head) {
      const answer = await api('PUT', repository, `/pulls/${number}/merge`, { sha: head, merge_method: 'merge' });
      const commit = field(answer, 'sha');
      if (field(answer, 'merged') !== true || !isCommit(commit)) throw new GitHubError(`GitHub did not merge pull request ${number}.`);
      return commit;
    },

    async fetchBranch(clone, repository, branch) {
      const ref = `refs/nightshift/${branch}`;
      await remoteGit(clone, repository, (url) => ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', url, `+refs/heads/${branch}:${ref}`]);
      return resolveCommit(clone, ref);
    },
  };
}
