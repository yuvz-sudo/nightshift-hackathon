// The functions of a source file, and small changes that break it. Used to find untested code and to prove tests.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import ts from 'typescript';
import { parseSource } from './coverage.ts';
import { programPath } from './programs.ts';

export interface SourceFunction {
  /** With the names around it, such as `TagPath.match`. */
  readonly name: string;
  readonly startLine: number;
  readonly endLine: number;
}

/** Replaces the text from `start` to `end`. The result still parses. */
export interface SmallChange {
  readonly line: number;
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
  readonly what: string;
}

export interface Syntax {
  readonly functions: readonly SourceFunction[];
  readonly changes: readonly SmallChange[];
}

const FLIPPED = new Map<ts.SyntaxKind, string>([
  [ts.SyntaxKind.EqualsEqualsEqualsToken, '!=='],
  [ts.SyntaxKind.ExclamationEqualsEqualsToken, '==='],
  [ts.SyntaxKind.EqualsEqualsToken, '!='],
  [ts.SyntaxKind.ExclamationEqualsToken, '=='],
  [ts.SyntaxKind.LessThanToken, '>='],
  [ts.SyntaxKind.GreaterThanEqualsToken, '<'],
  [ts.SyntaxKind.GreaterThanToken, '<='],
  [ts.SyntaxKind.LessThanEqualsToken, '>'],
]);

const isDigits = (text: string) => text !== '' && [...text].every((character) => character >= '0' && character <= '9');

function readScript(path: string, text: string): Syntax {
  const source = parseSource(path, text);
  const functions: SourceFunction[] = [];
  const changes: SmallChange[] = [];
  const lineAt = (position: number) => source.getLineAndCharacterOfPosition(position).line + 1;
  const add = (node: ts.Node, replacement: string, what: string) => {
    const start = node.getStart(source);
    changes.push({ line: lineAt(start), start, end: node.end, replacement, what });
  };

  /** The name a function has by itself or gets from where it is put. */
  const nameOf = (node: ts.Node): string | undefined => {
    if (ts.isClassLike(node)) return node.name?.text;
    if (!ts.isFunctionLike(node) || !('body' in node) || node.body === undefined) return undefined;
    if (ts.isConstructorDeclaration(node)) return 'constructor';
    if (node.name) return node.name.getText(source);
    const { parent } = node;
    if (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) return parent.name.getText(source);
    return ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken ? parent.left.getText(source) : undefined;
  };

  const visit = (node: ts.Node, names: readonly string[]): void => {
    const own = nameOf(node);
    const inner = own === undefined ? names : [...names, own];
    if (own !== undefined && !ts.isClassLike(node)) functions.push({ name: inner.join('.'), startLine: lineAt(node.getStart(source)), endLine: lineAt(node.end) });
    if (ts.isBinaryExpression(node)) {
      const flipped = FLIPPED.get(node.operatorToken.kind);
      if (flipped !== undefined) add(node.operatorToken, flipped, 'a comparison was flipped');
    } else if (ts.isNumericLiteral(node)) {
      if (isDigits(node.getText(source))) add(node, String(Number(node.text) + 1), 'a number was changed');
    } else if (node.kind === ts.SyntaxKind.TrueKeyword) add(node, 'false', 'true and false were swapped');
    else if (node.kind === ts.SyntaxKind.FalseKeyword) add(node, 'true', 'true and false were swapped');
    else if (ts.isReturnStatement(node) && node.expression) add(node, 'return;', 'a return value was dropped');
    ts.forEachChild(node, (child) => visit(child, inner));
  };
  visit(source, []);
  return { functions, changes };
}

function readPython(text: string): Syntax {
  const output = execFileSync(programPath('python3'), ['-I', join(import.meta.dirname, 'python_syntax.py')], {
    input: text, encoding: 'utf8', timeout: 30_000, maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'],
  });
  return JSON.parse(output) as Syntax;
}

export const isScript = (path: string) => ['.js', '.mjs', '.cjs', '.jsx'].some((end) => path.endsWith(end));

/** Throws for a file that cannot be parsed or is of another language. */
export function readSyntax(path: string, text: string): Syntax {
  if (path.endsWith('.py')) return readPython(text);
  if (isScript(path)) return readScript(path, text);
  throw new Error(`Functions cannot be read from ${path}.`);
}

/** The innermost function around a line. */
export function functionAt(functions: readonly SourceFunction[], line: number): SourceFunction | undefined {
  return functions
    .filter(({ startLine, endLine }) => startLine <= line && line <= endLine)
    .reduce<SourceFunction | undefined>((best, one) => (best && best.endLine - best.startLine < one.endLine - one.startLine ? best : one), undefined);
}

/** At most `limit` changes in the given lines, spread out evenly. Those inside `within` come first. */
export function chooseChanges(changes: readonly SmallChange[], lines: ReadonlySet<number>, within: SourceFunction, limit: number): SmallChange[] {
  const usable = changes.filter(({ line }) => lines.has(line)).toSorted((a, b) => a.start - b.start);
  const isInside = ({ line }: SmallChange) => within.startLine <= line && line <= within.endLine;
  const spread = (all: readonly SmallChange[], count: number) =>
    all.length <= count ? [...all] : Array.from({ length: count }, (_, index) => all[Math.floor((index * all.length) / count)]!);
  const inside = spread(usable.filter(isInside), limit);
  return [...inside, ...spread(usable.filter((change) => !isInside(change)), limit - inside.length)];
}

export const applyChange = (text: string, { start, end, replacement }: SmallChange) => text.slice(0, start) + replacement + text.slice(end);
