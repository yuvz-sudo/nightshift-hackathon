Read docs/PLAN.md again. Milestone 5 was reviewed, and pull request 1 was checked on GitHub and SonarQube.
Build milestone 6 only. The final 6-hour run should start around noon today, so prefer the smallest design
that is safe, and commit after each part.

**Why:** overnight the crew worked for 2 hours and watched for 4. Most real rejections were "not covered by
tests". The crew should write the missing tests, then try those fixes again.

**1. A test writer**
- New work type: `write a test`. Tirion writes it under Omega, like a fix, in the same confined worktree.
- Order of work: SonarQube issues first; then tests for code that blocked a rejected fix, followed by one
  new try of that fix; then other untested code, largest untested functions first.
- Find untested code from the coverage the baseline already measures. Include source files that no test
  loads at all, such as `src/v6` in `fast-xml-parser`: the baseline does not count them today.
- Where: `fast-xml-parser` (`spec/`) and the `Paytm-Hackathon` backend (its `tests/`). Not the Paytm
  frontend, which has no test runner, and not `validator.js`, where every line is already run.
- A test task may only add one new test file. It may never change source code, existing tests, settings or
  dependencies. Enforce that in code, on the diff.
- Tests must not use the network, the real clock, random values or real secrets.

**2. Proof that a test is worth keeping.** All of these, judged by code:
- It passes on the unchanged source, three times in a row, and so does the target's full check once.
- It runs lines that no test ran before. Record how many.
- It notices broken code: make up to 5 small changes, one at a time, in the newly run lines of a throwaway
  worktree (flip a comparison, change a number, drop a `return` value). The test must fail for at least
  half of them, and for at least one. Record the numbers. Run only the new test file for this.
- The reviewer then checks that it asserts intended behaviour, and does not lock in an obvious bug.
- A test that fails on the unchanged source may have found a real bug. Do not keep it and do not change the
  source: list it in the report under "Possible bugs for a person", with the test and its output.

**3. Publishing:** accepted tests go through the same pull requests and the same SonarQube gate. Check how
SonarQube treats the test folders, and say so if new tests could fail the gate.

**4. The report**
- Its first lines must let someone understand the night in 30 seconds: what was merged, what waits for a
  person, what went wrong. Dry humour is welcome, but never at the cost of accuracy.
- Code writes every number. The last summary said "Some issue of some tried could not be fixed", because
  numbers are removed from the model's text. Fix that sentence properly.
- Show times in local time with the time zone, and show tests written, lines newly run and broken versions
  caught.

**5. Limits and safety**
- `CREW_WATCH_HOURS` stays the end of the run. Never start a task that cannot finish and be published
  before it. If the queue empties, keep looking for more untested code before only watching.
- After 3 failed tries in the same file, leave that file alone.
- A kill at any point must not lose or repeat a test task. Old saved runs must still open.
- Update the README's settings and commands, and `.env.example`.

**Tests:** a good test is kept; one that asserts nothing is rejected; one that changes source is rejected; a
flaky one is rejected; one that fails on unchanged source is reported as a possible bug; a rejected fix is
accepted after its test exists; SIGKILL during a test task.

Show me a short plan before you write code. When done, run the tests and the linter, show their output and
commit. Then do a local trial without pushing: 2 test tasks in `fast-xml-parser` and 1 in the Paytm backend.
Show me each test, its numbers, how long it took, and how many untested functions are left to work on.
