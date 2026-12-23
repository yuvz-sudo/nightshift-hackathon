// Whether an earlier fix on the integration branch has already dealt with an issue.
import { changedPlaces } from './evidence.ts';
import { diffFile, listFixCommits, readFileAt } from './git.ts';
import type { Cover, Issue } from './state.ts';

export type CoverResult =
  /** The flagged name is gone from the flagged place, through a fix of the same rule. */
  | { readonly state: 'fixed'; readonly cover: Cover }
  /** The flagged code was changed, but that alone does not show that the issue is gone. */
  | { readonly state: 'changed'; readonly cover: Cover }
  | { readonly state: 'open' };

export const squeeze = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The single name SonarQube marked, such as `parseInt`. A longer text could still be wrong after a change inside it. */
function flaggedName(lines: readonly string[], { startLine, endLine, startColumn, endColumn }: Issue): string | undefined {
  if (startLine === undefined || startLine !== endLine || startColumn === undefined || endColumn === undefined) return undefined;
  const text = lines[startLine - 1]?.slice(startColumn, endColumn) ?? '';
  return /^[\w$]+$/.test(text) ? text : undefined;
}

/** Whether a line uses the name by itself. `Number.parseInt` does not use the global `parseInt`. */
function usesName(line: string, name: string): boolean {
  for (let at = line.indexOf(name); at !== -1; at = line.indexOf(name, at + 1)) {
    if (!/[\w$.]/.test(line[at - 1] ?? ' ') && !/[\w$]/.test(line[at + name.length] ?? ' ')) return true;
  }
  return false;
}

/** `base` is the code SonarQube saw, so the issue's line numbers belong to it. */
export async function findCover(repo: string, base: string, head: string, issue: Issue): Promise<CoverResult> {
  const { startLine, file } = issue;
  const original = await readFileAt(repo, base, file);
  if (original === undefined || startLine === undefined) return { state: 'open' };
  const originalLines = original.split('\n');
  const code = squeeze(originalLines.slice(startLine - 1, issue.endLine ?? startLine).join('\n'));
  if (code === '') return { state: 'open' };
  const name = flaggedName(originalLines, issue);

  const isGone = async (commit: string): Promise<boolean> => {
    const text = (await readFileAt(repo, commit, file)) ?? '';
    if (name === undefined) return !squeeze(text).includes(code);
    const place = changedPlaces(await diffFile(repo, base, commit, file)).find(({ removed }) => removed.includes(startLine));
    const lines = text.split('\n');
    return place !== undefined && !place.added.some((line) => usesName(lines[line - 1] ?? '', name));
  };

  if (!(await isGone(head))) return { state: 'open' };
  for (const { commit, key, subject } of await listFixCommits(repo, base, head, file)) {
    if (!(await isGone(commit))) continue;
    const sameRule = subject.startsWith(`Fix ${issue.rule} in `);
    return { state: name !== undefined && sameRule ? 'fixed' : 'changed', cover: { commit, issue: key } };
  }
  return { state: 'open' };
}
