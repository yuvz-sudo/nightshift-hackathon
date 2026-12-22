Read docs/PLAN.md first. It is the spec for this project.

Build milestone 1 only: the project skeleton, the state store and the resume logic.

- Node.js 22.18 or later, TypeScript, ES modules. Use the built-in `node:test` runner.
- Install `@future-agi/omega-core`, `@future-agi/omega-sdk` and `@future-agi/omega-memory`.
  Never install anything from the `@omega` npm scope.
- Check the installed packages' type definitions before using an Omega API. Do not guess names.
- Define the crew as an Omega workflow with four steps: planner, fixer, verifier, reporter.
  For now each step uses a clearly named fake that only tests can select.
- Save progress and write the timestamped event log exactly as the plan's rules describe.
- Provide `npm start` (starts, or resumes if there is unfinished work), `npm test` and `npm run lint`.

Prove the resume logic with a test that starts the crew in a child process, kills it with SIGKILL
while an issue is being fixed, starts it again, and checks that finished issues did not run twice
and the interrupted one completed.

Show me your plan before you write code. When done, run the tests and the linter, show their
output, and commit. Do not start milestone 2.
