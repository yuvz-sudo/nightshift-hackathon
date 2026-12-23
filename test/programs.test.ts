import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, relative } from 'node:path';
import { test, type TestContext } from 'node:test';
import { findProgram } from '../src/programs.ts';
import { isProgressLine, withoutTrailingSlashes } from '../src/text.ts';

/** Folders `a` and `b`, with a program `tool` in `b`. */
function folders(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'nightshift-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const [a, b] = [join(root, 'a'), join(root, 'b')];
  for (const folder of [a, b]) mkdirSync(folder, { mode: 0o755 });
  writeFileSync(join(b, 'tool'), '#!/bin/sh\n', { mode: 0o755 });
  return { a, b, searchPath: [a, b].join(delimiter) };
}

test('a program is found by its full path, and only when it can be run', (t) => {
  const { a, b, searchPath } = folders(t);
  writeFileSync(join(a, 'tool'), 'not a program', { mode: 0o644 });
  assert.equal(findProgram('tool', searchPath), join(b, 'tool'));
  assert.throws(() => findProgram('missing', searchPath), /missing was not found/);
  assert.throws(() => findProgram('tool', relative(process.cwd(), b)), /not found/, 'relative folders do not count');
});

test('a program that every user can replace is refused, also behind a link', (t) => {
  const { a, b, searchPath } = folders(t);
  chmodSync(b, 0o777);
  assert.throws(() => findProgram('tool', searchPath), /every user can change/);
  symlinkSync(join(b, 'tool'), join(a, 'tool'));
  assert.throws(() => findProgram('tool', a), /every user can change/);
  chmodSync(b, 0o755);
  assert.equal(findProgram('tool', a), join(a, 'tool'));
  chmodSync(join(b, 'tool'), 0o777);
  assert.throws(() => findProgram('tool', a), /every user can change/);
});

test('only the slashes at the end of an address are removed', () => {
  assert.equal(withoutTrailingSlashes('http://host/a//b///'), 'http://host/a//b');
  assert.equal(withoutTrailingSlashes('http://host'), 'http://host');
  assert.equal(withoutTrailingSlashes('///'), '');
});

test('rows of progress dots are told from other output', () => {
  for (const line of ['.....', '  ․․․․․․․  ', '...... [ 45%]', '......[100%]']) assert.ok(isProgressLine(line), line);
  for (const line of ['', '....', '..... failed', '․․․․․!․․', '..... [x%]', '..... [%]', 'a.....']) assert.ok(!isProgressLine(line), line);
});
