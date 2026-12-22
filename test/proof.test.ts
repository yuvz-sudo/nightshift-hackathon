// What counts as run by a test, and what may be accepted without one.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { hashOf, isPlaceRun, readPythonCoverage, readV8Coverage } from '../src/coverage.ts';
import { changedPlaces } from '../src/evidence.ts';
import { isMechanical } from '../src/mechanical.ts';
import { filesForReview } from '../src/reviewer.ts';

function directory(t: TestContext): string {
  const path = realpathSync(mkdtempSync(join(tmpdir(), 'nightshift-')));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

const everything = () => true;

test('V8 coverage tells run lines from lines that were only loaded', (t) => {
  const root = directory(t);
  const source = `export function used(value) {
  if (value > 3) {
    return 'big';
  }
  // A comment.
  return 'small';
}
export function unused() {
  return 1;
}
export const short = (x) => isNaN(x);
`;
  writeFileSync(join(root, 'a.mjs'), source);
  writeFileSync(join(root, 'never.mjs'), 'export const x = 1;\n');
  writeFileSync(join(root, 'main.mjs'), "import { used } from './a.mjs';\nused(1);\n");
  const folder = join(root, 'coverage');
  execFileSync(process.execPath, ['main.mjs'], { cwd: root, env: { ...process.env, NODE_V8_COVERAGE: folder } });
  writeFileSync(join(folder, 'coverage-cut-off.json'), '{"result": [');
  const coverage = readV8Coverage(folder, root, (path) => path !== 'main.mjs');
  assert.deepEqual(coverage, { 'a.mjs': { hash: hashOf(source), code: [1, 2, 3, 6, 8, 9, 11], run: [1, 2, 6] } });
});

test('coverage.py lines are read, with continued lines belonging to their statement', (t) => {
  const root = directory(t);
  mkdirSync(join(root, 'backend/app'), { recursive: true });
  const source = 'def f(a):\n    if a:\n        return g(\n            a,\n        )\n    else:\n        return h(\n            1)\n';
  writeFileSync(join(root, 'backend/app/x.py'), source);
  const report = join(root, 'report.json');
  writeFileSync(report, JSON.stringify({ files: { 'app/x.py': { executed_lines: [1, 2, 3], missing_lines: [7] } } }));
  assert.deepEqual(readPythonCoverage(report, root, 'backend', everything), {
    'backend/app/x.py': { hash: hashOf(source), code: [1, 2, 3, 4, 5, 7, 8], run: [1, 2, 3, 4, 5] },
  });
  assert.deepEqual(readPythonCoverage(join(root, 'missing.json'), root, 'backend', everything), {});
});

test('a changed place counts when its old or its new lines run', () => {
  const file = (code: number[], run: number[]) => ({ hash: '', code, run });
  const place = (removed: number[], added: number[]) => ({ path: 'a', removed, added, above: [3, 3] as const });
  assert.ok(isPlaceRun(place([4], [4]), file([4], [4]), file([4], [])));
  assert.ok(isPlaceRun(place([4], [4]), file([4], []), file([4], [4])));
  assert.ok(!isPlaceRun(place([4], [4]), file([3, 4], [3]), file([3, 4], [3])));
  assert.ok(!isPlaceRun(place([4], [4]), undefined, undefined), 'a file no test loads');
  assert.ok(isPlaceRun(place([4], []), file([3], [3]), file([3], [3])), 'a lone bracket goes with the code above');
  assert.ok(!isPlaceRun(place([4], []), file([3], []), file([3], [])));
});

test('changed places have the line numbers of both versions', () => {
  const patch = [
    'diff --git a/src/a.js b/src/a.js', '--- a/src/a.js', '+++ b/src/a.js',
    '@@ -2,5 +2,5 @@ function x() {', ' keep', '-old', '+new 1', '+new 2', ' keep', '--- old', ' keep',
    '@@ -20,0 +21,1 @@', '+added',
  ].join('\n');
  assert.deepEqual(changedPlaces(patch), [
    { path: 'src/a.js', removed: [3], added: [3, 4], above: [2, 2] },
    { path: 'src/a.js', removed: [5], added: [], above: [4, 5] },
    { path: 'src/a.js', removed: [], added: [21], above: [20, 20] },
  ]);
});

const S7773 = 'javascript:S7773';
const S9011 = 'typescript:S9011';

test('mechanical: only `Number.` before parseInt, parseFloat and NaN', () => {
  const yes = (before: string, after: string) => assert.ok(isMechanical(S7773, 'a.js', before, after), after);
  const no = (before: string, after: string, path = 'a.js') => assert.ok(!isMechanical(S7773, path, before, after), after);
  yes('x = parseInt(a, 10);', 'x = Number.parseInt(a, 10);');
  yes('f(parseFloat(a), NaN); y = parseInt(b);', 'f(Number.parseFloat(a), Number.NaN); y = parseInt(b);');
  yes('list.map(parseInt);', 'list.map(Number.parseInt);');

  no('x = isNaN(a);', 'x = Number.isNaN(a);');
  no('x = isFinite(a);', 'x = Number.isFinite(a);');
  no('x = parseInt(a, 10);', 'x = Number.parseInt(a, 8);');
  no('x = parseInt(a); i++;', 'x = Number.parseInt(a);');
  no('x = parseInt(a);', 'x = Number.parseInt(a); y();');
  no('x = parseInt(a); y = isNaN(a);', 'x = Number.parseInt(a); y = Number.isNaN(a);');
  no("x = 'parseInt(a)';", "x = 'Number.parseInt(a)';");
  no('x = `parseInt`;', 'x = `Number.parseInt`;');
  no('x = lib.parseInt(a);', 'x = lib.Number.parseInt(a);');
  no('x = { parseInt };', 'x = { Number.parseInt };');
  no('const Number = lib; x = parseInt(a);', 'const Number = lib; x = Number.parseInt(a);');
  no('function f(parseInt) { return parseInt(a); }', 'function f(parseInt) { return Number.parseInt(a); }');
  no("import { parseInt } from './own.js'; parseInt(a);", "import { parseInt } from './own.js'; Number.parseInt(a);");
  no('x = parseInt(a);', 'x = parseInt(a);');
  no('x = parseInt(a', 'x = Number.parseInt(a');
  no('x = parseInt(a)', 'x = Number.parseInt(a)', 'a.py');
  assert.ok(!isMechanical('javascript:S1', 'a.js', 'x = parseInt(a);', 'x = Number.parseInt(a);'), 'the rule must match too');
});

test('mechanical: only type="submit" on a plain button without a type', () => {
  const page = (button: string) => `export const A = (props) => <form>${button}Save</button></form>;\n`;
  const check = (before: string, after: string) => isMechanical(S9011, 'a.tsx', page(before), page(after));
  assert.ok(check('<button disabled={busy}>', '<button type="submit" disabled={busy}>'));
  assert.ok(check('<button disabled={busy}>', '<button disabled={busy} type="submit">'));
  assert.ok(check('<button>', "<button type='submit'>"));

  assert.ok(!check('<button>', '<button type="button">'));
  assert.ok(!check('<button>', '<button type="reset">'));
  assert.ok(!check('<button {...props}>', '<button {...props} type="submit">'));
  assert.ok(!check('<button type="button">', '<button type="submit">'));
  assert.ok(!check('<button type={kind}>', '<button type={kind} type="submit">'));
  assert.ok(!check('<button disabled={busy}>', '<button type="submit" disabled={busy} type="submit">'));
  assert.ok(!check('<button disabled={busy}>', '<button type="submit" disabled={!busy}>'));
  assert.ok(!check('<button disabled={busy}>', '<button type="submit">'));
  const custom = (type: string) => `export const A = () => <Button${type}>Save</Button>;\n`;
  assert.ok(!isMechanical(S9011, 'a.tsx', custom(''), custom(' type="submit"')), 'a component may treat its type in any way');
  const text = (type: string) => `const html = '<button${type}>';\n`;
  assert.ok(!isMechanical(S9011, 'a.tsx', text(''), text(' type="submit"')));
});

test('a file too large for the reviewer is cut to the part around the change, and says so', () => {
  const before = [{ path: 'a.js', text: Array.from({ length: 1000 }, (_, index) => `line ${index + 1}`).join('\n') }];
  const patch = ['diff --git a/a.js b/a.js', '--- a/a.js', '+++ b/a.js', '@@ -500 +500 @@', '-line 500', '+changed'].join('\n');
  assert.deepEqual(filesForReview({ patch, before }), before);
  const [file] = filesForReview({ patch, before }, 5000);
  assert.match(file!.note!, /too large/);
  assert.match(file!.text, /^\[lines left out\]\nline 400\n[\s\S]*\nline 500\n[\s\S]*\nline 600\n\[lines left out\]$/);
});
