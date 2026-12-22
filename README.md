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

The files in `review-cases/` include code from fast-xml-parser (Copyright (c) 2017 Amit Kumar Gupta) and validator.js
(Copyright (c) 2018 Chris O'Hara), both under the MIT license.
