Read docs/PLAN.md again. Milestone 3 was reviewed. The pipeline works, but it accepted a wrong fix:
commit `741f326` in the `fast-xml-parser` clone removed an `i++` that skipped the `[` in a tag path.
Build milestone 4 only: make acceptance trustworthy, keep the crew on watch, and write the report.

**1. Only accept what we can prove**
- Always skip rule S2310 in code, with a reason, as we do for vulnerabilities.
- Measure which source lines the target's checks really run. Prefer tools that need no change to the
  target, such as Node's built-in V8 coverage and `pytest-cov` in the checks environment. Tell me what
  works for each target. Line numbers must match the code being changed, also after earlier fixes.
- For each changed place, look at the old lines that were removed or replaced, and at the new ones.
  If the checks run none of them, reject the fix with the reason `not covered by tests`.
- Allow one exception: a short list in code of mechanical changes that cannot alter behaviour. Match
  on the rule AND verify the shape of the diff in code, not only the rule:
  - S7773, only for `parseInt`, `parseFloat` and `NaN` becoming their `Number.` form. `isNaN` and
    `isFinite` are NOT in this list, because the `Number.` versions do not convert their argument.
  - S9011, only for adding `type="button"` to a button that is not inside a form. If that cannot be
    shown, treat the fix as not covered.
  Record these as `accepted as mechanical, not covered by tests`. Never call them tested.

**2. A better reviewer**
- Give the reviewer the full file before the change as well as the diff, with a size limit. It must
  say what the old code did and why the new code does the same.
- Take its model from `CREW_REVIEWER_MODEL`, so it can differ from the fixer's.
- Add `npm run review:check`. It gives the real reviewer a few saved changes with known answers,
  including the wrong fix above and some correct ones, and prints how many it judged correctly.
  Run it with `ollama:qwen3-coder:latest` and show me the result, even if it is bad.

**3. Stay on watch**
- `CREW_WATCH_HOURS` sets the least time the crew stays on duty, counted from the start of the run
  and kept across restarts. When the queue is empty before then, the crew reads SonarQube again every
  15 minutes and handles issues it has not seen in this run.
- The log must show clearly when the crew was working and when it was only watching. Never invent
  work or slow work down to fill time.

**4. The reporter (a real Omega agent)**
- Write `report.md` in the run directory from the saved state and log only. Code produces every number
  and table. The agent writes only a short summary, and the report is still written if it fails.
- Include: time working, watching and waiting; restarts; each accepted fix with its commit, its
  evidence and that SonarQube has not confirmed it; each rejected fix and why; what was skipped; which
  parts have no tests; and what a person should check first.
- Be honest and easy to read over a morning coffee. Put the bad news near the top.

**Tests:** cover each rule above, including the wrong fix as a regression test, an `isNaN` change that
is not covered, a lookalike diff that hides another edit in a "mechanical" fix, a restart while
watching, and a report when the reporter's model is down. No network or real model in tests.

Show me your plan before you write code. When done, run the tests and the linter, show their output
and commit. Then run the crew on 5 issues from `validator.js` and 5 from `Paytm-Hackathon`, and show me
the report, every diff, and the average time per issue. Do not push anything.
