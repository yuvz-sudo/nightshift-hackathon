// The few changes that cannot alter behaviour, so they may be accepted without a test that runs them.
// The rule alone proves nothing: the new file must be the old one plus the allowed insertions, and nothing else.
import ts from 'typescript';
import { parseSource } from './coverage.ts';

const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;

/** `isNaN` and `isFinite` are not here: their `Number.` versions do not convert the argument. */
const NUMBER_GLOBALS = new Set(['parseInt', 'parseFloat', 'NaN']);

/** Where text may be inserted in the old file, by offset, and what may be inserted there. */
type Insertions = ReadonlyMap<number, RegExp>;

function everyNode(source: ts.SourceFile, visit: (node: ts.Node) => void): void {
  const walk = (node: ts.Node): void => {
    visit(node);
    ts.forEachChild(node, walk);
  };
  walk(source);
}

const isAssignment = (node: ts.Node): node is ts.BinaryExpression =>
  ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment;

/** Whether the name is read as a value, in one of the places where that is certain. */
function isPlainRead(node: ts.Identifier): boolean {
  const { parent } = node;
  if (ts.isBinaryExpression(parent)) return !(isAssignment(parent) && parent.left === node);
  if (ts.isCallExpression(parent)) return true;
  if (ts.isPropertyAssignment(parent) || ts.isVariableDeclaration(parent)) return parent.initializer === node;
  if (ts.isArrowFunction(parent)) return parent.body === node;
  if (ts.isPrefixUnaryExpression(parent)) return parent.operator !== ts.SyntaxKind.PlusPlusToken && parent.operator !== ts.SyntaxKind.MinusMinusToken;
  return ts.isReturnStatement(parent) || ts.isConditionalExpression(parent) || ts.isParenthesizedExpression(parent) || ts.isTemplateSpan(parent);
}

/** Whether the file gives `Number` or one of the globals another meaning. */
function redefinesNumber(source: ts.SourceFile): boolean {
  let found = false;
  everyNode(source, (node) => {
    if (isAssignment(node) && /^(?:(?:globalThis|window|global|self)\s*\.\s*)?(?:Number|parseInt|parseFloat|NaN)\b/.test(node.left.getText(source))) found = true;
    if (!ts.isIdentifier(node) || !(node.text === 'Number' || NUMBER_GLOBALS.has(node.text))) return;
    const { parent } = node;
    const isMember =
      ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent) || ts.isMethodDeclaration(parent) ||
      ts.isPropertyDeclaration(parent) || ts.isPropertySignature(parent) || ts.isMethodSignature(parent);
    if (!isMember && (parent as { name?: ts.Node }).name === node) found = true;
  });
  return found;
}

/** S7773: `Number.` in front of the globals that are the very same function or value. */
function numberInsertions(source: ts.SourceFile): Insertions {
  const places = new Map<number, RegExp>();
  if (redefinesNumber(source)) return places;
  everyNode(source, (node) => {
    if (ts.isIdentifier(node) && NUMBER_GLOBALS.has(node.text) && isPlainRead(node)) places.set(node.getStart(source), /Number\./y);
  });
  return places;
}

/** S9011: `type="submit"` on a plain `<button>` without a type. HTML already treats such a button as a submit button. */
function submitInsertions(source: ts.SourceFile): Insertions {
  const places = new Map<number, RegExp>();
  everyNode(source, (node) => {
    if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
    if (!ts.isIdentifier(node.tagName) || node.tagName.text !== 'button' || node.typeArguments) return;
    const { properties } = node.attributes;
    if (properties.some((property) => ts.isJsxSpreadAttribute(property) || property.name.getText(source).toLowerCase() === 'type')) return;
    for (const { end } of [node.tagName, ...properties]) places.set(end, /\s+type=(["'])submit\1/y);
  });
  return places;
}

const MECHANICAL_RULES: Readonly<Record<string, { readonly insertions: (source: ts.SourceFile) => Insertions; readonly shape: string }>> = {
  S7773: { insertions: numberInsertions, shape: 'only putting `Number.` before parseInt, parseFloat or NaN' },
  S9011: { insertions: submitInsertions, shape: 'only adding type="submit" to a <button> without a type attribute or spread props' },
};

const ruleOf = (rule: string) => {
  const id = rule.slice(rule.indexOf(':') + 1);
  return Object.hasOwn(MECHANICAL_RULES, id) ? MECHANICAL_RULES[id] : undefined;
};

/** The one change that needs no test for this rule, in words, or undefined when there is none. */
export function mechanicalShape(rule: string): string | undefined {
  return ruleOf(rule)?.shape;
}

/** Whether `after` is `before` plus at least one insertion that the rule allows, and nothing else. */
export function isMechanical(rule: string, path: string, before: string, after: string): boolean {
  const known = ruleOf(rule);
  if (!known || !SCRIPT_FILE.test(path)) return false;
  const source = parseSource(path, before);
  // Positions in a file that does not parse mean nothing.
  if ((source as unknown as { parseDiagnostics: readonly unknown[] }).parseDiagnostics.length > 0) return false;
  const places = known.insertions(source);
  let inserted = 0;
  let to = 0;
  for (let from = 0; from <= before.length; from++) {
    const allowed = places.get(from);
    if (allowed) {
      allowed.lastIndex = to;
      const match = allowed.exec(after);
      if (match) {
        to += match[0].length;
        inserted++;
      }
    }
    if (from < before.length && before[from] !== after[to++]) return false;
  }
  if (to !== after.length || inserted === 0) return false;
  // Two attributes on one element, or anything else that is not valid code.
  const result = parseSource(path, after);
  if ((result as unknown as { parseDiagnostics: readonly unknown[] }).parseDiagnostics.length > 0) return false;
  let repeated = false;
  everyNode(result, (node) => {
    if (!ts.isJsxAttributes(node)) return;
    const names = node.properties.filter(ts.isJsxAttribute).map((property) => property.name.getText(result));
    if (names.filter((name) => name === 'type').length > 1) repeated = true;
  });
  return !repeated;
}
