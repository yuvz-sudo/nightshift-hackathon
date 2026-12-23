// What the code itself can prove about a diff, before any model sees it.
import type { ChangedPlace } from './coverage.ts';
import type { ChangedFile } from './git.ts';
import { looksLikeSecret } from './secrets.ts';

export const MAX_CHANGED_FILES = 3;
export const MAX_CHANGED_LINES = 60;

export const SUPPRESSIONS: readonly (readonly [name: string, pattern: RegExp])[] = [
  ['NOSONAR', /\bNOSONAR\b/gi],
  ['an ESLint suppression', /\beslint-(?:disable|enable)|\/\*\s*eslint\s/gi],
  ['a TypeScript suppression', /@ts-(?:ignore|nocheck|expect-error)/gi],
  ['a Ruff or Flake8 suppression', /#\s*(?:ruff|flake8)\s*:|#\s*noqa\b/gi],
  ['a Python type or lint suppression', /#\s*(?:type|mypy|pyright)\s*:\s*\w*ignore|#\s*pylint\s*:|#\s*nosec\b/gi],
  ['a coverage suppression', /\b(?:istanbul|c8|v8)\s+ignore\b|#\s*pragma\s*:\s*no\s*cover/gi],
  [
    'a skipped or focused test',
    /\b(?:describe|context|suite|it|test|specify)\.(?:skip|only|todo)\b|\b(?:xit|xdescribe|xtest|fit|fdescribe)\s*\(|\bpytest\.(?:mark\.(?:skip|xfail)\w*|skip|xfail|importorskip)\b|\bunittest\.skip|\bskipTest\s*\(/g,
  ],
];

const TEST_FILE = /(?:^|\/)(?:tests?|specs?|__tests__)\/|[._-](?:test|spec)s?\.[^/]+$|(?:^|\/)(?:test_[^/]+|conftest)\.py$/i;

const SETTINGS_FILE =
  /(?:^|\/)(?:\.?sonar[^/]*\.(?:properties|json|ya?ml)|\.eslint[^/]*|eslint\.config\.[^/]+|[jt]sconfig[^/]*\.json|\.?ruff\.toml|pyproject\.toml|pytest\.ini|setup\.cfg|tox\.ini|\.flake8|\.?pylintrc|mypy\.ini|\.coveragerc|\.nycrc[^/]*|\.c8rc[^/]*|\.mocharc[^/]*|jasmine[^/]*\.json|(?:jest|vitest|vite|webpack|babel|karma)[^/]*\.config\.[^/]+|\.babelrc[^/]*|\.gitattributes|\.gitignore|package(?:-lock)?\.json)$/i;

function count(lines: readonly string[], pattern: RegExp): number {
  return lines.reduce((total, line) => total + (line.match(pattern)?.length ?? 0), 0);
}

/** The added and removed lines of a unified diff, without their `+` and `-`. */
export function changedLines(patch: string): { added: string[]; removed: string[] } {
  const added: string[] = [];
  const removed: string[] = [];
  let inHunk = false;
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git ')) inHunk = false;
    else if (line.startsWith('@@ ')) inHunk = true;
    else if (inHunk && line.startsWith('+')) added.push(line.slice(1));
    else if (inHunk && line.startsWith('-')) removed.push(line.slice(1));
  }
  return { added, removed };
}

/**
 * The groups of neighbouring changed lines in a diff, with their line numbers. A path that git had to
 * quote keeps its quotes, matches no file, and so never counts as covered.
 */
export function changedPlaces(patch: string): ChangedPlace[] {
  const places: ChangedPlace[] = [];
  let path = '';
  let inHunk = false;
  let before = 0;
  let after = 0;
  let removed: number[] = [];
  let added: number[] = [];
  const finish = () => {
    if (removed.length + added.length > 0) places.push({ path, removed, added, above: [before - removed.length - 1, after - added.length - 1] });
    removed = [];
    added = [];
  };
  for (const line of patch.split('\n')) {
    const hunk = /^@@ -(\d+)(,0)?(?:,\d+)? \+(\d+)(,0)?(?:,\d+)? @@/.exec(line);
    if (line.startsWith('diff --git ')) {
      finish();
      inHunk = false;
    } else if (hunk) {
      finish();
      inHunk = true;
      // An empty side names the line before it.
      before = Number(hunk[1]) + (hunk[2] ? 1 : 0);
      after = Number(hunk[3]) + (hunk[4] ? 1 : 0);
    } else if (!inHunk) {
      const file = /^(?:--- a|\+\+\+ b)\/(.*?)\t?$/.exec(line);
      if (file) path = file[1]!;
    } else if (line.startsWith('-')) removed.push(before++);
    else if (line.startsWith('+')) added.push(after++);
    else if (line.startsWith(' ')) {
      finish();
      before++;
      after++;
    }
  }
  finish();
  return places;
}

/** Why the diff cannot be accepted, or undefined when nothing speaks against it. */
export function findViolation(
  files: readonly ChangedFile[],
  patch: string,
  allowedPaths: readonly string[],
  knownSecrets: readonly string[] = [],
): string | undefined {
  if (files.length === 0) return 'Nothing was changed.';

  for (const file of files) {
    if (SETTINGS_FILE.test(file.path)) return `It edits a lint, test, build or Sonar settings file: ${file.path}.`;
    if (TEST_FILE.test(file.path) && (file.status === 'D' || file.removed > 0)) {
      return `It deletes tests or lines of tests: ${file.path}.`;
    }
    if (!allowedPaths.some((prefix) => file.path.startsWith(prefix))) return `It changes a file outside the allowed paths: ${file.path}.`;
    if (file.status === 'D') return `It deletes a file: ${file.path}.`;
    if (file.specialMode) return `It adds a link or changes the mode of a file: ${file.path}.`;
    if (file.binary) return `It changes a binary file: ${file.path}.`;
  }

  if (files.length > MAX_CHANGED_FILES) return `It changes ${files.length} files; the limit is ${MAX_CHANGED_FILES}.`;
  const size = files.reduce((total, file) => total + file.added + file.removed, 0);
  if (size > MAX_CHANGED_LINES) return `It changes ${size} lines; the limit is ${MAX_CHANGED_LINES}.`;

  const { added, removed } = changedLines(patch);
  for (const [name, pattern] of SUPPRESSIONS) {
    // Editing a line that already had one is fine. Adding one is not.
    if (count(added, pattern) > count(removed, pattern)) return `It adds ${name}.`;
  }
  if (looksLikeSecret(added.join('\n'), knownSecrets)) return 'It adds something that looks like a secret.';
  return undefined;
}

/** The result of each test in a JUnit XML report. A test listed twice counts as passed only if both passed. */
export function parseJunit(xml: string): Map<string, boolean> {
  const results = new Map<string, boolean>();
  for (const [, attributes = '', body = ''] of xml.matchAll(/<testcase\b((?:[^>"]|"[^"]*")*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const attribute = (name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1] ?? '';
    const id = `${attribute('classname')}::${attribute('name')}`;
    const passed = !/<(?:failure|error|skipped)\b/.test(body);
    results.set(id, passed && (results.get(id) ?? true));
  }
  return results;
}
