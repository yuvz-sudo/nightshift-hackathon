# nightshift-hackathon
AI agents that do a boring developer chore overnight. Built for the Night Shift hackathon.

## Commands

- `npm start` starts the crew, or resumes the run that did not finish. The report is `runs/<start time>/report.md`.
- `npm run plan` prints what would be queued and skipped, and changes nothing.
- `npm run review:check` gives the reviewing model saved changes with known answers and counts its correct ones.
- `npm test` and `npm run lint` need no network and no model.

## Settings for watching and reviewing

- `CREW_WATCH_HOURS`: the least time a new run stays on duty, restarts included. With an empty queue it reads
  SonarQube again every 15 minutes. Without it, the run ends with the queue.
- `CREW_REVIEWER_MODEL`: the model that reviews fixes, such as `ollama:qwen3-coder:latest`. Defaults to `CREW_MODEL`.

## What is accepted

A fix is accepted only when the target's checks still pass, they run a line of every changed place, and the reviewer
agrees. Code that no test runs may only get two mechanical changes, whose exact shape is checked in code: `Number.`
before `parseInt`, `parseFloat` or `NaN`, and `type="submit"` on a plain `<button>` without a type. The report never
calls these tested. A line that ran is not proof that it is right, so a person still has to read the diffs.

An issue that an earlier fix of the same run also resolved is listed as already fixed, with the commit that did it.

## Pull requests

`npm start` pushes to GitHub, through the `gh` you are signed in to. After every 10 accepted fixes in a target, and when
its queue ends, it pushes the branch `nightshift/<start time>` and opens a pull request in the target's `repository`.
Only repositories of `yuvz-sudo` are accepted, so nothing reaches the original projects of the forks.

SonarQube must then pass exactly the pushed commit. An older, missing or late result (30 minutes) never counts. When the
gate fails, the fixes that caused it are taken out and it is checked once more. With `mergeWhenPassed` in `targets.json`
the crew merges a passed pull request itself; otherwise it stays open for a person.

The files in `review-cases/` include code from fast-xml-parser (Copyright (c) 2017 Amit Kumar Gupta) and validator.js
(Copyright (c) 2018 Chris O'Hara), both under the MIT license.
