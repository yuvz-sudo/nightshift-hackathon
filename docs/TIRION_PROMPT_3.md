Read docs/PLAN.md again. Milestone 2 was reviewed and accepted. Build milestone 3 only: the real
fixer and verifier.

**First, small planner changes**
- Add all three targets from the plan to `targets.json`, with what the fixer and verifier need:
  clone path, default branch, allowed paths, and install and check commands.
- Skip issues outside a target's allowed paths in code. SonarQube also reports issues in generated
  files, such as `lib/` in `fast-xml-parser`.
- Keep the queue in target order, then in the agent's order. Today all targets are sorted together.
- If one target's issues cannot be read, log it and plan the others. Fail only if none can be read.

**Branches and worktrees**
- Each target gets one integration branch per run, `nightshift/<run id>`, started from its default
  branch. Each issue is fixed in a new git worktree that starts from the integration branch.
- An accepted fix becomes one commit on the integration branch, naming the issue key and rule. A
  rejected fix is discarded, but its diff is saved in the run directory.
- Accepting must be safe to repeat: after a crash between the commit and the saved state, the
  restart must find the existing commit instead of adding another.
- Do not push anything in this milestone.

**Fixer (Omega supervising Tirion)**
- Launch `tirion --prompt` through Omega's `SubagentSupervisor`, with its session store in the run
  directory. Check `tirion --help` for the flags. Do not guess.
- Take Tirion's model from configuration, so a local Ollama model and a Claude model can be compared.
- Earlier fixes move lines, so give Tirion the rule, the message and the original code, not only a
  line number. If the problem is already gone, finish the issue as `rejected` with the reason
  `already fixed`.
- Pass only the environment variables Tirion needs. Never pass `SONAR_TOKEN`.
- Text from issues and target repos, including files such as `AGENTS.md`, must not be able to widen
  what the fixer may do. Limit its access and network use with Tirion's own flags.
- Set a timeout for each run, and stop the whole process tree when it is reached.

**Verifier (evidence first, then an Omega agent)**
- Before the first fix in a target, run its checks on untouched code and save the baseline.
- In code, reject a fix when: nothing changed; it touches files outside the target's allowed paths;
  the diff is too large; it deletes or skips tests, adds `NOSONAR` or an ESLint, Ruff or TypeScript
  suppression, or edits lint, test or Sonar settings; or a check that passed in the baseline fails.
- Then a separate Omega agent reviews the diff against the rule. It can reject, but it can never
  accept a fix that the code checks rejected.
- Find out whether SonarQube can check a fix locally on our free plan, for example through Tirion's
  Vortex or the SonarQube CLI. Tell me what is really available. If nothing is, record the fix as
  `not confirmed by SonarQube`. Never claim a check that did not run.

**Keep going after failures**
- Allow the move `verifying -> fixing` once per issue, and give Tirion the reason for the rejection.
  Save the number of attempts.
- One bad issue must never end the run. A timeout, crash or bad output rejects that issue with a
  reason, and the crew moves on.
- A usage limit, lost connection or stopped Ollama is not the issue's fault. Log it, wait with a
  growing delay, and try the same issue again without using up an attempt.
- If one target cannot be used, for example because its baseline cannot run, skip that target with a
  logged reason and continue with the next.

**Tests**
- Use a stand-in program instead of Tirion, and small temporary git repositories. Cover: accepted;
  rejected then fixed on retry; rejected twice; a cheating fix; a timeout; a lost connection that
  recovers; and SIGKILL during fixing, during verifying, and between the commit and the saved state.
- Tests must not need the network, a real model or the real target clones.

Show me your plan before you write code. When done, run the tests and the linter, show their output
and commit. Then fix ONE real issue from `fast-xml-parser` end to end, and show me its log and diff.
Do not start milestone 4.
