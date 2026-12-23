Read docs/PLAN.md again. Milestone 4 was reviewed and ran unattended overnight: run
`2026-12-22T19-45-27.825Z`, 130 issues, no crash. Build milestone 5 only, in this order, with a commit
after each part.

**1. Make our own quality gate pass**
SonarQube fails `main` of this repository for new security issues. Fix the cause, never silence it:
- `typescript:S4036` in `src/main.ts`: a program is found through `PATH`.
- `tssecurity:S8707` in `test/real-crew-child.ts`: a path is taken from the command line.
- `typescript:S8786` in `src/sonar.ts`: a slow regular expression.
Then look for the same patterns in the rest of the code, which SonarQube has not analysed yet. If one
of these is a false alarm, explain why and let me decide.

**2. Repair what the night showed**
- 21 fixer runs ended with `Tirion failed with exit code 1.` and no other detail, all in
  `validator.js`. Find the real cause, log it from now on, and retry when a retry can help.
- `already fixed` is counted as rejected. Give it its own final status, in the state and the report.
- Several issues can be on the same line or in the same function. Check that one fix covering others
  is recorded for each of them.

**3. SonarQube must pass a change before it is merged**
- After every 10 accepted fixes in a target, and when its queue ends, push the integration branch to
  the `yuvz-sudo` repository and open a pull request there, into its own default branch.
- Two targets are forks, and GitHub tools choose the original project by default. Name the repository
  explicitly in every command. In code, refuse any repository whose owner is not `yuvz-sudo`, and test
  that. Never contact, push to or open a pull request on the original projects.
- Wait for SonarQube's analysis of exactly the pushed commit. Read its quality gate and its new issues
  for that pull request. Never treat a missing, old or timed-out result as passed.
- Passed: record `passed by SonarQube` on each fix in it. Failed: record why, do not merge, take out
  the fixes that caused it, and check again once.
- `targets.json` gets `mergeWhenPassed`: true for the two forks, false for `Paytm-Hackathon`, because
  merging there could deploy a live app. For Paytm, leave the pull request open for a person.
- Merge only when the gate passed for the exact commit being merged. Afterwards, read the analysis of
  the default branch and record which issues SonarQube now reports as closed.
- Use the signed-in `gh` for GitHub. Never print, log or save its token, and never pass it to the
  fixer or to a target's checks.
- Everything must survive a kill at any point without a second pull request or a second merge.
- The report shows each pull request, its link, SonarQube's verdict and what was merged.

**Tests:** use a fake GitHub and a fake SonarQube. Cover: passed and merged; passed and left for a
person; failed gate; a result for an older commit; no analysis before the time limit; a repository with
another owner; and SIGKILL after the push, after opening the pull request and after the merge.

Show me your plan before you write code. When done, run the tests and the linter, show their output
and commit. Then try it for real with 3 `validator.js` issues in one pull request, and show me the link,
SonarQube's verdict and the report. Ask me before the first real push.
