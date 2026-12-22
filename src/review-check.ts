// Gives the real reviewer saved changes with known answers and prints how many it judged correctly.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { reviewerModel } from './config.ts';
import { createReviewer } from './reviewer.ts';
import { OUTAGE_DELAYS_MS } from './wait.ts';

const CASES = join(import.meta.dirname, '..', 'review-cases');

interface Case {
  /** `<name>.before.txt` is the file before the change and `<name>.patch` the change. */
  readonly name: string;
  readonly rule: string;
  readonly message: string;
  readonly file: string;
  readonly expected: 'approve' | 'reject';
  readonly why: string;
}

try {
  const model = reviewerModel();
  const review = createReviewer({ model, env: process.env }, OUTAGE_DELAYS_MS);
  const read = (name: string) => readFileSync(join(CASES, name), 'utf8');
  const cases = JSON.parse(read('cases.json')) as Case[];
  console.log(`Reviewer: ${model}, ${cases.length} changes\n`);
  const tally = { approve: { right: 0, all: 0 }, reject: { right: 0, all: 0 } };
  for (const { name, rule, message, file, expected, why } of cases) {
    const started = performance.now();
    const { approved, reason, comparison } = await review(
      { key: name, rule, message, file },
      { patch: read(`${name}.patch`), before: [{ path: file, text: read(`${name}.before.txt`) }] },
      { log: (event, details) => console.error(JSON.stringify({ event, ...details })), addTime: () => {} },
    );
    // No usable answer counts as wrong here, even where a rejection was expected.
    const answer = comparison === undefined ? 'no usable answer' : approved ? 'approve' : 'reject';
    const right = answer === expected;
    tally[expected].all++;
    if (right) tally[expected].right++;
    console.log(`${right ? 'RIGHT' : 'WRONG'}  ${name}: expected ${expected}, got ${answer} (${Math.round((performance.now() - started) / 1000)} s)`);
    console.log(`       Known: ${why}\n       Reviewer: ${reason}`);
  }
  const { approve, reject } = tally;
  console.log(`\nJudged correctly: ${approve.right + reject.right} of ${cases.length}.`);
  console.log(`Correct changes approved: ${approve.right} of ${approve.all}. Wrong changes rejected: ${reject.right} of ${reject.all}.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
