// Stands in for GitHub's `gh`. Usage: fake-gh.ts <control dir> <gh's own arguments>
// Repositories are bare ones in <control dir>/remotes. <control dir>/pulls.json holds the pull requests.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { programPath } from '../src/programs.ts';
import { readLedger } from './fakes.ts';

export interface FakePull {
  readonly number: number;
  readonly repository: string;
  readonly branch: string;
  readonly base: string;
  state: 'open' | 'closed';
  mergeCommit?: string;
  /** The branch's commit when it was merged. */
  mergedHead?: string;
}

export const remotePath = (control: string, repository: string) => join(control, 'remotes', `${repository}.git`);
export const readPulls = (control: string): FakePull[] => (existsSync(join(control, 'pulls.json')) ? (JSON.parse(readFileSync(join(control, 'pulls.json'), 'utf8')) as FakePull[]) : []);
export const readCalls = (control: string) => readLedger(join(control, 'gh.jsonl')).map((line) => JSON.parse(line) as { args: string[] });

function git(repository: string, ...args: string[]): string {
  return execFileSync(programPath('git'), ['-C', repository, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

export function branchHead(control: string, repository: string, branch: string): string | undefined {
  return git(remotePath(control, repository), 'for-each-ref', '--format=%(objectname)', `refs/heads/${branch}`) || undefined;
}

function fail(status: number, message: string): never {
  console.error(`gh: ${message} (HTTP ${status})`);
  process.exit(1);
}

if (import.meta.main) {
  const [control = '', ...args] = process.argv.slice(2);
  if (args[0] === 'auth') process.exit(0);
  appendFileSync(join(control, 'gh.jsonl'), `${JSON.stringify({ args })}\n`);

  /** Stops here, with everything before it done, until the test has killed the crew. */
  const hangAt = async (name: string) => {
    const path = join(control, `hang-${name}`);
    if (!existsSync(path)) return;
    writeFileSync(join(control, 'reached'), '');
    while (existsSync(path)) await sleep(20);
    process.exit(1);
  };

  const option = (name: string) => args[args.indexOf(name) + 1] ?? '';
  const fields = Object.fromEntries(args.flatMap((arg, index) => (args[index - 1] === '--raw-field' ? [[arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)]] : [])));
  const method = option('--method');
  const url = new URL(args.find((arg) => arg.startsWith('repos/'))!, 'http://localhost');
  const [, , owner, name, ...rest] = url.pathname.split('/');
  const repository = `${owner}/${name}`;
  const path = rest.join('/');
  const remote = remotePath(control, repository);
  if (!existsSync(remote)) fail(404, 'Not Found');

  const outage = join(control, 'gh-outage');
  if (existsSync(outage)) {
    const left = Number(readFileSync(outage, 'utf8'));
    if (left > 0) {
      writeFileSync(outage, String(left - 1));
      console.error('error connecting to api.github.com');
      process.exit(1);
    }
  }

  const pulls = readPulls(control);
  const save = () => writeFileSync(join(control, 'pulls.json'), JSON.stringify(pulls));
  const describe = ({ number, branch, base, state, mergeCommit, mergedHead }: FakePull) => ({
    number,
    html_url: `https://github.example/${repository}/pull/${number}`,
    state,
    merged_at: mergeCommit === undefined ? null : new Date().toISOString(),
    merge_commit_sha: mergeCommit ?? null,
    head: { ref: branch, sha: mergedHead ?? branchHead(control, repository, branch), repo: { full_name: repository } },
    base: { ref: base, repo: { full_name: repository } },
  });
  const answer = (value: unknown) => console.log(JSON.stringify(value));
  const found = pulls.find((pull) => path.startsWith(`pulls/${pull.number}`));

  if (path === '') answer({ full_name: repository, default_branch: 'main' });
  else if (path.startsWith('git/ref/heads/')) {
    const commit = branchHead(control, repository, path.slice('git/ref/heads/'.length));
    if (commit === undefined) fail(404, 'Not Found');
    await hangAt('after-push');
    answer({ object: { sha: commit } });
  } else if (path === 'pulls' && method === 'GET') {
    answer(pulls.filter((pull) => `${owner}:${pull.branch}` === url.searchParams.get('head')).map(describe));
  } else if (path === 'pulls' && method === 'POST') {
    if (pulls.some((pull) => pull.state === 'open' && pull.branch === fields.head)) fail(422, 'A pull request already exists');
    const pull: FakePull = { number: pulls.length + 1, repository, branch: fields.head!, base: fields.base!, state: 'open' };
    pulls.push(pull);
    save();
    await hangAt('after-open');
    answer(describe(pull));
  } else if (found && method === 'GET') answer(describe(found));
  else if (found && method === 'PUT' && path.endsWith('/merge')) {
    const head = branchHead(control, repository, found.branch)!;
    if (found.state !== 'open') fail(405, 'Pull Request is not mergeable');
    if (fields.sha !== head) fail(409, 'Head branch was modified. Review and try the merge again.');
    const base = branchHead(control, repository, found.base)!;
    const commit = git(remote, 'commit-tree', `${head}^{tree}`, '-p', base, '-p', head, '-m', 'Merge');
    git(remote, 'update-ref', `refs/heads/${found.base}`, commit, base);
    Object.assign(found, { state: 'closed', mergeCommit: commit, mergedHead: head });
    save();
    await hangAt('after-merge');
    answer({ merged: true, sha: commit });
  } else fail(404, 'Not Found');
}
