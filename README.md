# nightshift-hackathon
AI agents that do a boring developer chore overnight. Built for the Night Shift hackathon.

## Commands

- `npm start` starts the crew, or resumes the run that did not finish. The report is `runs/<start time>/report.md`.
- `npm run plan` prints what would be queued and skipped, and changes nothing.
- `npm run review:check` gives the reviewing model saved changes with known answers and counts its correct ones.
- `npm run trial -- yuvz-sudo_fast-xml-parser=2` writes and proves that many tests for a target, and prints their numbers.
  It reads no issues and pushes nothing. Its records are in `runs/trials/`.
- `npm test` and `npm run lint` need no network and no model.

## Settings

Copy `.env.example` to `.env`. A setting left empty counts as not set.

- `SONAR_ORGANIZATION`: required. `SONAR_TOKEN` is only needed for private projects, `SONAR_URL` only for another server.
- `CREW_MODEL`: required, the model that plans and writes the summary, such as `ollama:qwen3-coder:latest`.
- `CREW_FIXER_MODEL`: required, the model Tirion uses for fixes and tests.
- `CREW_REVIEWER_MODEL`: the model that reviews both. Defaults to `CREW_MODEL`.
- `CREW_FIXER_TIMEOUT_SECONDS`: the limit for one Tirion run. Defaults to 900.
- `CREW_TARGETS`: project keys from `targets.json`, separated by commas. Defaults to all.
- `CREW_MAX_ISSUES`: the most issues one run takes on. Tests do not count.
- `CREW_WATCH_HOURS`: the length of a new run, restarts included. SonarQube is read again every 15 minutes, and with no
  issue left the crew writes tests. No task starts in the last 30 minutes (in runs under 2 hours: the last quarter), which
  are for publishing. A pull request that is not finished by the end stays open, and nothing is merged after it.
  Without this setting, the run ends with the queue and only writes tests that a rejected fix needs.

Python 3 must be on `PATH` for targets with Python code.

## What is accepted

A fix is accepted only when the target's checks still pass, they run a line of every changed place, and the reviewer
agrees. Code that no test runs may only get two mechanical changes, whose exact shape is checked in code: `Number.`
before `parseInt`, `parseFloat` or `NaN`, and `type="submit"` on a plain `<button>` without a type. The report never
calls these tested. A line that ran is not proof that it is right, so a person still has to read the diffs.

Each SonarQube issue gets up to 2 tries, whatever else failed in its file. After 3 failed tries at tests for the same file,
the crew writes no more tests for that file. Failed fixes do not count towards this.

An issue that an earlier fix of the same run also resolved is listed as already fixed, with the commit that did it.

## Tests

Targets with `tests` in `targets.json` get new tests: first for code that kept a fix from being accepted, which then gets one
new try, then for functions with 4 to 20 untested lines, then for all others, the largest first each time. A test task may only add one file. A test is kept when

- it passes three times in a row on the unchanged code, and so do the target's checks,
- it runs lines that no test ran before,
- it fails for at least half of up to 5 small changes that break those lines, and for at least one,
- the reviewer agrees that it asserts what the code is meant to do.

A test that fails on unchanged code is not kept. The report lists it under "Possible bugs for a person", together with files
that cannot be loaded. The test can be the one that is wrong.

## Pull requests

`npm start` pushes to GitHub, through the `gh` you are signed in to. After every 10 accepted fixes and tests in a target,
when its issues are done, and when there is nothing left to do, it pushes the branch `nightshift/<start time>` and opens a pull request in the target's `repository`.
Only repositories of `yuvz-sudo` are accepted, so nothing reaches the original projects of the forks.

SonarQube must then pass exactly the pushed commit. An older, missing or late result (30 minutes) never counts. When the
gate fails, the changes that caused it are taken out and it is checked once more. SonarQube treats the test folders as normal
code, so new tests can fail the gate too, for example with over 3% duplicated lines. When it names no cause, the tests are
taken out first, with the fixes that rest on them. With `mergeWhenPassed` in `targets.json`
the crew merges a passed pull request itself; otherwise it stays open for a person.

The files in `review-cases/` include code from fast-xml-parser (Copyright (c) 2017 Amit Kumar Gupta) and validator.js
(Copyright (c) 2018 Chris O'Hara), both under the MIT license.
