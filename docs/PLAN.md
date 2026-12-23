# Tech-debt night crew: build plan

A small crew of Omega agents works through a repository's open SonarQube issues overnight.
Tirion writes each fix, SonarQube and the test suite judge it, and a report is ready by morning.
Nothing reaches a target's default branch unless SonarQube passed exactly that commit in a pull request, and for
Paytm-Hackathon only a person merges.

## Crew

| Agent | Job | Hands to |
| --- | --- | --- |
| Planner | Reads open SonarQube issues, skips risky ones, orders the queue | Fixer |
| Fixer | Runs `tirion --prompt` in a fresh git worktree, one issue per branch | Verifier |
| Verifier | Runs tests, checks the diff size, checks SonarQube; accepts, retries once with the reason, or rejects | Reporter |
| Reporter | Writes the morning report from saved records only | You |

## Rules the code must keep

1. **Saved progress.** Each issue moves `queued -> fixing -> verifying -> accepted | rejected`, or from `fixing` to
   `already_fixed` when an earlier fix of the run covered it. A fix that SonarQube does not pass can become `rejected`.
   Every move is written to disk (temp file, then rename) before the next step starts.
2. **No repeated work.** On restart, finished issues are skipped. An issue interrupted in `fixing`
   gets its worktree recreated; one interrupted in `verifying` is only verified again.
3. **The verifier decides from evidence**: exit codes, diff and SonarQube results. It never relies on
   the fixer's own claim of success.
4. **No cheating.** Reject a fix that deletes or skips tests, adds `NOSONAR`, or edits Sonar config.
5. **Never push to a target's default branch.** Changes get there only by merging a pull request whose exact commit
   SonarQube passed, and only where `targets.json` has `mergeWhenPassed: true` (the two forks).
6. **Limits.** Each Tirion run has a timeout. On a usage limit or lost connection, log it, wait and
   retry; do not mark the issue as failed.
7. **Honest log.** `runs/<start-time>/events.jsonl` gets a real timestamp for every event, including
   failures, waits, restarts and a heartbeat every 5 minutes. Never edit it by hand.
8. **No secrets** in the repo, logs or reports.

## Target repositories

The crew takes a list of targets. Each has a SonarQube project key, a clone path and its own check
commands. Clones live outside this repo in `../targets/<repo name>`. Work through them in this order.

**Target 1:** `yuvz-sudo/Paytm-Hackathon` (chosen Dec 22), SonarQube key `yuvz-sudo_Paytm-Hackathon`,
organization `yuvz-sudo`. SonarQube reported 42 open issues on Dec 22: 32 frontend, 6 backend, 4 Docker.
Python/FastAPI backend with pytest tests in `dukaan-saathi/backend`, React/TypeScript frontend
without tests in `dukaan-saathi/frontend`.

- Work in a separate clone, on branches only. Render may deploy from `main`, so never push to it.
- Backend fixes are checked with pytest. Frontend fixes are checked with `npm run build`, which
  includes the type check, plus SonarQube. The report must say that no frontend tests exist.
- Skip Docker issues: nothing here can prove those fixes work.
- The backend suite has 218 tests and took 14 minutes in one process with coverage on. Run it in
  parallel without coverage: `pytest -n 8` (needs `pytest-xdist`) took 53 seconds on this Mac with
  the same results.
- Before the first fix, run the checks on untouched code and save the result as the baseline. Reject
  a fix when it breaks a test that passed in the baseline. Report baseline failures separately.
- Known baseline failures: 4 news tests in `tests/test_advisor.py`. `app/services/news.py` compares
  article dates with the real clock, not `clock.now()`, so its November test data is now too old.

**Target 2:** `yuvz-sudo/fast-xml-parser`, a fork. Only fix issues in `src/`; `lib/` is generated.

- Install: `npm ci --ignore-scripts`.
- Check: `npx --no-install jasmine "spec/*spec.js"` and
  `npx --no-install tsc --noEmit spec/typings/typings-test.ts`.
- Baseline on Dec 22: 343 specs, 0 failures, 2 disabled specs, about 3 seconds.

**Target 3:** `yuvz-sudo/validator.js`, a fork. Only fix issues in `src/`; everything the build
writes is generated and ignored by git.

- Install: `npm install --ignore-scripts --no-package-lock`.
- Check: `npm run build`, `npm run lint` and
  `npx --no-install mocha --require @babel/register --reporter dot --recursive`.
- Baseline on Dec 22: 323 passing, about 5 seconds for all three.
- Most issues are one simple rule (S7773), so this target comes last.

**All targets**

- The default branch is `main` for target 1 and `master` for the forks. Never push to either.
- Push and open pull requests only in `yuvz-sudo` repositories, never in the original projects. The code refuses any
  other owner.

## Building blocks

- Omega workflow checkpoints: cookbook 39 (`AgentWorkflowRunner`, `onEvent`, `resume`).
- Omega supervising Tirion: cookbook 52 (`SubagentSupervisor`, `FileSubagentSessionStore`).
- Tirion headless: `tirion --prompt ... --cd <worktree> --access <level>
  --prompt-permission-mode fail-on-ask --timeout <seconds> --format result-json`.
  Exit code 75 means the connection was lost and a rerun is safe; 143 can mean the timeout ran out.
- Install only from the `@future-agi` npm scope. Omega's docs import from `@omega/core`; use the
  `@future-agi/omega-core` equivalent and never install from the `@omega` scope.

## Milestones

Each one ends with passing tests and a commit.

1. State store and resume logic, tested by killing a real child process with SIGKILL.
2. Planner reading real SonarQube issues.
3. Fixer and Verifier completing one real issue end to end.
4. Reporter, README and `.env.example`.
5. Rehearsal on 2 or 3 issues, including the pull-the-plug test.
6. The unattended run, at least 6 hours, started by 5:59 PM IST on Dec 23 at the very latest.
7. Quality gate passing on `main`, demo video, feedback form, submission by 11:59 PM IST.

## Before the unattended run

- Mac on power with the lid open, started under `caffeinate -is`.
- Enough queued issues, or a rescan interval, to give the crew real work for 6 hours.
- No touching it: answering a question from an agent counts as touching.
