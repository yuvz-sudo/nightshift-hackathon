# Tech-debt night crew: build plan

A small crew of Omega agents works through a repository's open SonarQube issues overnight.
Tirion writes each fix, SonarQube and the test suite judge it, and a report is ready by morning.
Nothing reaches the target repository's main branch without a person.

## Crew

| Agent | Job | Hands to |
| --- | --- | --- |
| Planner | Reads open SonarQube issues, skips risky ones, orders the queue | Fixer |
| Fixer | Runs `tirion --prompt` in a fresh git worktree, one issue per branch | Verifier |
| Verifier | Runs tests, checks the diff size, checks SonarQube; accepts, retries once with the reason, or rejects | Reporter |
| Reporter | Writes the morning report from saved records only | You |

## Rules the code must keep

1. **Saved progress.** Each issue moves `queued -> fixing -> verifying -> accepted | rejected`.
   Every move is written to disk (temp file, then rename) before the next step starts.
2. **No repeated work.** On restart, finished issues are skipped. An issue interrupted in `fixing`
   gets its worktree recreated; one interrupted in `verifying` is only verified again.
3. **The verifier decides from evidence**: exit codes, diff and SonarQube results. It never relies on
   the fixer's own claim of success.
4. **No cheating.** Reject a fix that deletes or skips tests, adds `NOSONAR`, or edits Sonar config.
5. **Never merge or push to the target's main branch.**
6. **Limits.** Each Tirion run has a timeout. On a usage limit or lost connection, log it, wait and
   retry; do not mark the issue as failed.
7. **Honest log.** `runs/<start-time>/events.jsonl` gets a real timestamp for every event, including
   failures, waits, restarts and a heartbeat every 5 minutes. Never edit it by hand.
8. **No secrets** in the repo, logs or reports.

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
