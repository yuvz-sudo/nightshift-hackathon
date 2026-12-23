// Which source lines a target's checks really run, read from Node's own V8 coverage or from coverage.py.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { SourceMap, type SourceMapPayload } from 'node:module';
import { join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export interface FileCoverage {
  /** Of the text the line numbers belong to, so they are never applied to another version of the file. */
  readonly hash: string;
  /** Lines with something that can run. Blank lines, comments and lone brackets are left out. */
  readonly code: readonly number[];
  readonly run: readonly number[];
}

/** By path in the repository. A file that no check loaded is missing. */
export type Coverage = Readonly<Record<string, FileCoverage>>;

export const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');

const sorted = (lines: Iterable<number>) => [...new Set(lines)].sort((a, b) => a - b);

export function parseSource(path: string, text: string): ts.SourceFile {
  const kind = /\.tsx$/.test(path) ? ts.ScriptKind.TSX : /\.[cm]?ts$/.test(path) ? ts.ScriptKind.TS : ts.ScriptKind.JSX;
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
}

interface Token {
  readonly start: number;
  readonly firstLine: number;
  readonly lastLine: number;
}

/** They run whether or not the code after them does. */
const NO_EVIDENCE = new Set([ts.SyntaxKind.ElseKeyword, ts.SyntaxKind.TryKeyword, ts.SyntaxKind.FinallyKeyword, ts.SyntaxKind.DoKeyword]);

/** The names, keywords and literals of a JavaScript or TypeScript file, by where they start. */
function readTokens(path: string, text: string): Map<number, Token> {
  const source = parseSource(path, text);
  const tokens = new Map<number, Token>();
  const lineOf = (position: number) => source.getLineAndCharacterOfPosition(position).line + 1;
  const visit = (node: ts.Node): void => {
    if (ts.isJSDoc(node) || node.kind === ts.SyntaxKind.EndOfFileToken) return;
    const children = node.getChildren(source);
    if (children.length > 0) {
      children.forEach(visit);
      return;
    }
    const start = node.getStart(source);
    const punctuation = node.kind >= ts.SyntaxKind.FirstPunctuation && node.kind <= ts.SyntaxKind.LastPunctuation;
    if (punctuation || NO_EVIDENCE.has(node.kind) || text.slice(start, node.end).trim() === '') return;
    tokens.set(start, { start, firstLine: lineOf(start), lastLine: lineOf(node.end) });
  };
  visit(source);
  return tokens;
}

function linesOf(tokens: Iterable<Token>): number[] {
  const lines: number[] = [];
  for (const { firstLine, lastLine } of tokens) for (let line = firstLine; line <= lastLine; line++) lines.push(line);
  return sorted(lines);
}

interface V8Report {
  readonly result: readonly {
    readonly url: string;
    readonly functions: readonly { readonly ranges: readonly { readonly startOffset: number; readonly endOffset: number; readonly count: number }[] }[];
  }[];
  readonly 'source-map-cache'?: Readonly<Record<string, { readonly data: SourceMapPayload | null; readonly lineLengths?: readonly number[] }>>;
}

/** The files `NODE_V8_COVERAGE` wrote to `folder`, one per process. `root` is the real path of the checkout. */
export function readV8Coverage(folder: string, root: string, covers: (path: string) => boolean): Coverage {
  const files = new Map<string, { text: string; tokens: Map<number, Token>; lineStarts: number[]; run: Set<Token>; uncalled: Set<Token> }>();
  const fileAt = (url: string) => {
    if (!url.startsWith('file:')) return undefined;
    const path = relative(root, fileURLToPath(url)).split(sep).join('/');
    if (path.startsWith('../') || !covers(path) || !existsSync(join(root, path))) return undefined;
    let file = files.get(path);
    if (!file) {
      const text = readFileSync(join(root, path), 'utf8');
      const lineStarts = [0];
      for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) lineStarts.push(at + 1);
      file = { text, tokens: readTokens(path, text), lineStarts, run: new Set(), uncalled: new Set() };
      files.set(path, file);
    }
    return file;
  };

  for (const name of existsSync(folder) ? readdirSync(folder) : []) {
    let report: V8Report;
    try {
      report = JSON.parse(readFileSync(join(folder, name), 'utf8')) as V8Report;
    } catch {
      continue; // A process that was killed can leave part of a file. What it ran then does not count.
    }
    for (const { url, functions } of report.result) {
      const file = fileAt(url);
      if (!file) continue;
      const ranges = functions.flatMap((entry) => entry.ranges).sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
      const length = ranges.reduce((end, range) => Math.max(end, range.endOffset), 0);
      const ran = new Uint8Array(length);
      // An inner range comes after the one around it and overrules it.
      for (const range of ranges) ran.fill(range.count > 0 ? 1 : 0, range.startOffset, range.endOffset);
      const uncalled = new Uint8Array(length);
      for (const { ranges: [whole] } of functions) if (whole?.count === 0) uncalled.fill(1, whole.startOffset, whole.endOffset);

      const cached = report['source-map-cache']?.[url];
      if (!cached) {
        // Another length means the code was changed while loading, without a source map to undo that.
        if (length !== file.text.length) continue;
        for (const token of file.tokens.values()) {
          if (ran[token.start]) file.run.add(token);
          else if (uncalled[token.start]) file.uncalled.add(token);
        }
        continue;
      }
      if (!cached.data || !cached.lineLengths) continue;
      const map = new SourceMap(cached.data);
      let offset = 0;
      for (const [line, columns] of cached.lineLengths.entries()) {
        for (let column = 0; column < columns; column++) {
          const didRun = ran[offset + column];
          if (!didRun && !uncalled[offset + column]) continue;
          const entry = map.findEntry(line, column);
          // Only where a mapping starts: the columns after it belong to no known place.
          if (!('originalLine' in entry) || entry.generatedLine !== line || entry.generatedColumn !== column) continue;
          if (!URL.canParse(entry.originalSource, url)) continue;
          const original = fileAt(new URL(entry.originalSource, url).href);
          const lineStart = original?.lineStarts[entry.originalLine];
          const token = lineStart === undefined ? undefined : original?.tokens.get(lineStart + entry.originalColumn);
          if (token) (didRun ? original?.run : original?.uncalled)?.add(token);
        }
        offset += columns + 1;
      }
    }
  }
  return Object.fromEntries(
    [...files].map(([path, { text, tokens, run, uncalled }]) => {
      // `const f = (x) => g(x);` runs when the file loads, but that says nothing about a body nobody calls.
      const doubtful = new Set(linesOf([...uncalled].filter((token) => !run.has(token))));
      return [path, { hash: hashOf(text), code: linesOf(tokens.values()), run: linesOf(run).filter((line) => !doubtful.has(line)) }];
    }),
  );
}

/** Files that no process loaded, as code of which nothing runs. V8 does not mention them. */
export function readUnloaded(root: string, paths: readonly string[]): Coverage {
  return Object.fromEntries(paths.map((path) => {
    const text = readFileSync(join(root, path), 'utf8');
    return [path, { hash: hashOf(text), code: linesOf(readTokens(path, text).values()), run: [] }];
  }));
}

interface PythonReport {
  readonly files: Readonly<Record<string, { readonly executed_lines: readonly number[]; readonly missing_lines: readonly number[]; readonly excluded_lines?: readonly number[] }>>;
}

/** The JSON report of coverage.py. Its paths start at `cwd`, a folder inside the checkout. */
export function readPythonCoverage(reportPath: string, root: string, cwd: string, covers: (path: string) => boolean): Coverage {
  if (!existsSync(reportPath)) return {};
  const report = JSON.parse(readFileSync(reportPath, 'utf8')) as PythonReport;
  const coverage: Record<string, FileCoverage> = {};
  for (const [name, file] of Object.entries(report.files)) {
    const path = posix.join(cwd, name);
    if (!covers(path) || !existsSync(join(root, path))) continue;
    const text = readFileSync(join(root, path), 'utf8');
    const recorded = new Map<number, boolean>([
      ...[...file.missing_lines, ...(file.excluded_lines ?? [])].map((line) => [line, false] as const),
      ...file.executed_lines.map((line) => [line, true] as const),
    ]);
    const code: number[] = [];
    const run: number[] = [];
    let statementRan: boolean | undefined;
    for (const [index, content] of text.split('\n').entries()) {
      const line = index + 1;
      const own = recorded.get(line);
      if (own === undefined && /^\s*(?:$|#|(?:else|finally|try)\s*:)/.test(content)) continue;
      // Only the first line of a statement is recorded. The lines after it belong to it.
      statementRan = own ?? statementRan;
      if (statementRan === undefined) continue;
      code.push(line);
      if (statementRan) run.push(line);
    }
    coverage[path] = { hash: hashOf(text), code, run };
  }
  return coverage;
}

/** One group of neighbouring changed lines. */
export interface ChangedPlace {
  readonly path: string;
  /** Line numbers before the change. */
  readonly removed: readonly number[];
  /** Line numbers after the change. */
  readonly added: readonly number[];
  /** The line above the place, before and after the change. */
  readonly above: readonly [before: number, after: number];
}

/** Whether the checks run a changed place, judged by its old and its new lines. */
export function isPlaceRun({ removed, added, above }: ChangedPlace, before: FileCoverage | undefined, after: FileCoverage | undefined): boolean {
  const sides = [{ lines: removed, file: before }, { lines: added, file: after }];
  if (sides.some(({ lines, file }) => lines.some((line) => file?.run.includes(line)))) return true;
  if (sides.some(({ lines, file }) => lines.some((line) => !file || file.code.includes(line)))) return false;
  // Only brackets, comments or blank lines. The closest code above decides, such as the block a bracket closes.
  return [{ line: above[0], file: before }, { line: above[1], file: after }].every(({ line, file }) => {
    const closest = file?.code.findLast((candidate) => candidate <= line);
    return closest !== undefined && file?.run.includes(closest);
  });
}
