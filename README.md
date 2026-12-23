# Alibi

**Every overnight code change needs one.**

Alibi is an overnight crew that clears a SonarQube backlog, and has to prove every change before it is merged.
The code, branches and logs still use its working name, Nightshift.

Built with [Tirion](https://www.sonarsource.com/) and run on [Omega](https://github.com/future-agi/omega) for the WeMakeDevs Night Shift hackathon.

On its first real try, the crew accepted a wrong fix. The tests passed and the AI reviewer approved it, but no test ever ran that code.
That is why every change now has to earn its merge.

## The crew

| Who | Runs on | Job | Hands over |
| --- | --- | --- | --- |
| Planner | Omega agent | Reads open issues from SonarQube Cloud, skips risky rules, orders the rest | A saved queue |
| Fixer | Tirion, supervised by Omega | Makes one fix, or writes one test file, in a confined copy of the repo | A diff |
| Verifier | Code, then an Omega reviewer agent | Runs the project's checks and confirms that they run the changed lines | Accepted, or back to the Fixer once with the reason |
| Publisher | Code only | Pushes a branch, opens a pull request, waits for SonarQube's verdict on that exact commit | A merge, or a pull request left open |
| Reporter | Code, plus an Omega agent for the summary | Writes the morning report, bad news first | `report.md` |

Every code change is made by Tirion. Nothing is merged until SonarQube has passed it.

## What it did on its own

The final run worked for 6 hours 30 minutes on 23 December 2026, 11:37 to 18:07 IST, with 0 restarts and nobody answering it.

| | |
| --- | --- |
| SonarQube fixes accepted | 85 (73 run by tests, 12 mechanical and marked untested) |
| Issues already solved by one of those fixes | 23 |
| Fixes rejected | 19 |
| New tests kept | 9 of 78 |
| Pull requests merged by the crew | 9, each after SonarQube passed the exact commit |
| Left for a person | [1 pull request](https://github.com/yuvz-sudo/Paytm-Hackathon/pull/1) with 12 fixes and 6 tests, passed by SonarQube |

| Run | Length | Restarts | Records |
| --- | --- | --- | --- |
| Final | 6 h 30 min | 0 | [log](runs/published/final/events.jsonl), [morning report](runs/published/final/report.md) |
| First night, before the crew could publish | 6 h 30 min | 0 | [log](runs/published/first-night/events.jsonl), [report](runs/published/first-night/report.md) |
| Pull-the-plug test in the demo video | short | 1, killed on purpose | [log](runs/published/pull-the-plug/events.jsonl), [report](runs/published/pull-the-plug/report.md) |

These are the crew's own files. The only change is that the home folder in paths was shortened to `~`. Times in the logs are UTC.

SonarQube also said no. It refused the crew's test for `TagPath.js` because 32.5% of its new lines were duplicated and the limit is 3%.
The crew took the test out. Hours later, three other tests passed in the same pull request, and it merged those.

## When the plug is pulled

Every state change is written to disk before the next step starts, and Omega checkpoints the workflow. `npm start` resumes an unfinished run:

- finished work is not repeated,
- an interrupted fix starts again from a clean copy,
- before it pushes, opens or merges, the crew asks GitHub what already exists.

The tests kill the crew at several points, including after a push, after opening a pull request and after a merge. The demo video shows a real kill.

## Known limits

- The local model writes weak tests. Only 9 of 78 test tasks gave one worth keeping.
- The crew does not check a test for repeated lines before SonarQube does.
- The reviewer model approves too easily, so it never decides alone.
- Merges rely on the project's checks, run locally, and on SonarQube. The crew does not wait for a repository's own CI.
- A line that a test ran is not proof that the line is right.

## AI tools used besides Tirion

- **Claude Code** wrote the plan and the milestone prompts in `docs/`, reviewed Tirion's plans and code, ran the tests, checked SonarQube results, drafted this README and the submission text, and edited the demo video.
- **qwen3-coder**, run locally with Ollama, is the model behind the crew's agents and its Tirion fixer.

## Run it

You need macOS, Node 22.18 or newer, Python 3, Tirion, the GitHub CLI signed in, Ollama with `qwen3-coder`, and the repos in `targets.json` cloned to the paths it gives.
The crew pushes to GitHub, so change `targets.json` and the allowed owner in `src/github.ts` to your own first.

```
npm install
export SONAR_ORGANIZATION=<your organization> CREW_MODEL=ollama:qwen3-coder:latest CREW_FIXER_MODEL=ollama:qwen3-coder:latest CREW_WATCH_HOURS=6.5
caffeinate -ims sh -c 'until npm start; do sleep 60; done'
```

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
