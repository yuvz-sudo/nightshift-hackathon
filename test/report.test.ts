import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Agents } from '../src/agents.ts';
import { runCrew } from '../src/crew.ts';
import { createReporter } from '../src/reporter.ts';
import { readEvents } from '../src/timeline.ts';
import { fakeAgents, fakeIssue } from './fakes.ts';
import { startModel } from './servers.ts';

const SECRET = 'squ_not_a_real_token';

/** A run with one tested, one mechanical, one rejected and two skipped issues, reported by the real reporter. */
async function reportWith(t: TestContext, modelUrl: string) {
  const root = mkdtempSync(join(tmpdir(), 'nightshift-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const agents = (runDir: string): Agents => {
    const fake = fakeAgents({ ledger: join(root, 'ledger') });
    return {
      ...fake,
      planner: {
        plan: () => Promise.resolve({
          queue: ['TESTED', 'MECHANICAL', 'REJECTED'].map(fakeIssue),
          skipped: ['S1', 'S2'].map((key) => ({ ...fakeIssue(key), reason: 'Security | needs a <b>person</b>.' })),
        }),
      },
      verifier: {
        prepareTarget(target, log) {
          log('target.preparing', { target, branch: 'nightshift/test' });
          log('target.baseline', { target, base: 'abcdef0123456789', checks: [{ name: 'tests', passed: true, failedTests: ['m::old'] }], withoutTests: ['web/src/'] });
          return Promise.resolve();
        },
        verify({ key }, { log }) {
          log('check.finished', { issue: key, attempt: 1, check: 'tests', passed: true });
          log('review.finished', { issue: key, approved: true, reason: `Looks the same. ${key === 'TESTED' ? SECRET : ''}` });
          return Promise.resolve(
            key === 'REJECTED'
              ? { accepted: false, final: true, reason: 'not covered by tests: src/fake.ts line 1' }
              : { accepted: true, commit: `commit-${key}`, sonarqube: 'not confirmed by SonarQube', evidence: key === 'TESTED' ? 'the tests run every changed place' : 'accepted as mechanical, not covered by tests' },
          );
        },
      },
      reporter: createReporter({ runDir, model: 'ollama:test-model', env: { OLLAMA_HOST: modelUrl }, knownSecrets: [SECRET] }),
    };
  };
  const runDir = await runCrew({ runsDir: join(root, 'runs'), agents });
  return { report: readFileSync(join(runDir, 'report.md'), 'utf8'), events: readEvents(join(runDir, 'events.jsonl')).events };
}

test('the report is complete, honest and has the bad news first', async (t) => {
  const model = await startModel(t, () => ({ summary: 'Some fixes were rejected. SonarQube has not confirmed any of them.' }));
  const { report, events } = await reportWith(t, model.url);
  const position = (text: string) => {
    assert.ok(report.includes(text), `${text}\n\n${report}`);
    return report.indexOf(text);
  };
  assert.ok(position('## The bad news first') < position('## Summary'));
  assert.ok(position('## Summary') < position('## Accepted fixes'));
  for (const text of [
    'SonarQube has confirmed none of the 2 accepted fixes', '1 issue of 3 tried could not be fixed', '1 accepted fix changed code that no test runs',
    'Some fixes were rejected.', '| Accepted | 2 (1 run by tests, 1 mechanical and not covered by tests) |', '`commit-TESTED`', '`commit-MECHANICAL`',
    'Evidence: accepted as mechanical, not covered by tests', 'SonarQube: not confirmed by SonarQube', 'not covered by tests: src/fake.ts line 1',
    '| 2 | fake\\_project | Security \\| needs a \\<b\\>person\\</b\\>. |', '`web/src/`', 'm::old', 'git log -p abcdef0123..nightshift/test',
    '| Time working |', '| Time watching with an empty queue |', '| Time waiting for limits, connections or SonarQube |', '| Restarts | 0 |',
  ]) position(text);
  assert.ok(!report.includes(SECRET));
  assert.equal(events.find((event) => event.event === 'report.written')!.summary, true);
  const told = JSON.stringify(model.calls[0]!.input);
  assert.doesNotMatch(told, /\d/, 'the agent gets no numbers to repeat');
  assert.doesNotMatch(told, /\bsome\b/i, 'no word stands in for a number');
  assert.match(told, /Not every issue that was tried could be fixed\./);
  const [title = '', , ...opening] = report.split('\n');
  assert.match(title, /^# Night report, \d{1,2} \w+ \d{4}, \d\d:\d\d \S+/, 'local time with its zone');
  assert.match(opening[0]!, /\*\*Merged:\*\* nothing/);
  assert.match(opening[1]!, /\*\*Waiting for you:\*\* 2 fixes and 0 tests not merged, on a local branch only/);
  assert.match(opening[2]!, /\*\*Went wrong:\*\* 1 fix rejected/);
});

test('with the model down, the report is written without a summary', async (t) => {
  const { report, events } = await reportWith(t, 'http://127.0.0.1:1');
  assert.match(report, /No summary: the reporting model gave no usable answer/);
  assert.match(report, /`commit-TESTED`/);
  assert.equal(events.find((event) => event.event === 'report.written')!.summary, false);
  assert.equal(events.at(-1)!.event, 'run.completed');
});

for (const summary of ['The crew fixed 12 issues.', 'Three fixes were accepted.', 'All fixes are verified.', 'Some issue of some tried could not be fixed.', ' ']) {
  test(`a summary like "${summary}" is refused`, async (t) => {
    const model = await startModel(t, () => ({ summary }));
    const { report } = await reportWith(t, model.url);
    assert.equal(model.calls.length, 2);
    assert.ok((model.calls[1]!.input as unknown as { problemWithPreviousAnswer: string }).problemWithPreviousAnswer);
    assert.match(report, /No summary:/);
  });
}
