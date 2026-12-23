// Finds the next piece of untested code that deserves a test, from what the checks really run.
import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import type { TestPlanner } from './agents.ts';
import type { Coverage, FileCoverage } from './coverage.ts';
import { changedPlaces } from './evidence.ts';
import type { LogEvent } from './events.ts';
import { diffFile, readFileAt } from './git.ts';
import { oneLine } from './planner.ts';
import { MAX_TEST_FAILURES_PER_FILE, testFailuresIn, type BrokenFile, type Issue, type IssueRecord, type RunState } from './state.ts';
import { functionAt, readSyntax, type SourceFunction } from './syntax.ts';
import type { Target } from './targets.ts';
import type { Workspace } from './workspace.ts';

export const TEST_RULE = 'nightshift:test';

/** What the checks run on the integration branch as it is now. */
export interface CodeState {
  readonly head: string;
  /** Only source files that the target's tests could cover. */
  readonly coverage: Coverage;
  /** Files that fail when they are loaded, with the error. No test can run them. */
  readonly broken: ReadonlyMap<string, string>;
}

export interface TestPlannerConfig {
  readonly targets: readonly Target[];
  /** Throws when the target cannot be used. */
  readonly readCode: (projectKey: string, log: LogEvent) => Promise<CodeState>;
  /** For a trial: how many test tasks each target gets. Without it, only the end of the run limits them. */
  readonly limits?: Readonly<Record<string, number>>;
}

interface Candidate {
  readonly task: Issue;
  /** Untested lines in the function. */
  readonly size: number;
}

/** Untested lines in a function that one short test can cover well. Larger functions mostly got tests that had to be refused. */
const MEDIUM = { min: 4, max: 20 };

/** Medium functions first, then the others. The largest comes first in both groups. */
function compareCandidates(a: Candidate, b: Candidate): number {
  const isMedium = ({ size }: Candidate) => size >= MEDIUM.min && size <= MEDIUM.max;
  return Number(isMedium(b)) - Number(isMedium(a)) || b.size - a.size;
}

/** Where a line of `path` at commit `from` is at commit `to`. */
async function moveLine(repo: string, from: string, to: string, path: string, line: number): Promise<number> {
  if (from === to) return line;
  let shift = 0;
  for (const { removed, added, above } of changedPlaces(await diffFile(repo, from, to, path))) {
    if (removed.includes(line)) return added[0] ?? above[1];
    if ((removed.at(-1) ?? above[0]) < line) shift += added.length - removed.length;
  }
  return line + shift;
}

function createTask(target: Target, file: string, { name, startLine, endLine }: SourceFunction, untested: readonly number[], mustRun: readonly number[]): Issue {
  // The untested lines are part of the key: the same function is only tried again once something changed.
  const key = `TEST-${createHash('sha256').update(JSON.stringify([target.projectKey, file, name, untested])).digest('hex').slice(0, 16).toUpperCase()}`;
  const words = `${posix.parse(file).name}_${name}`.replace(/[^A-Za-z0-9]/g, '_').slice(0, 60).toLowerCase();
  return {
    key,
    target: target.projectKey,
    rule: TEST_RULE,
    message: `Write a test for ${name}`,
    file,
    startLine,
    endLine,
    severity: 'INFO',
    type: 'TEST',
    test: { functionName: name, path: target.tests!.file.replace('{name}', `${words}_${key.slice(-6).toLowerCase()}`), mustRun },
  };
}

export function createTestPlanner(workspace: Workspace, { targets, readCode, limits }: TestPlannerConfig): TestPlanner {
  const unusable = new Set<string>();

  async function look(target: Target, state: Readonly<RunState>, log: LogEvent) {
    const { projectKey } = target;
    const repo = workspace.repo(projectKey);
    const { head, coverage, broken } = await readCode(projectKey, log);
    const seen = new Set(state.issues.map(({ key }) => key));
    const isOpen = (file: string) => !broken.has(file) && testFailuresIn(state, projectKey, file) < MAX_TEST_FAILURES_PER_FILE;
    const untestedIn = ({ code, run }: FileCoverage) => {
      const ran = new Set(run);
      return code.filter((line) => !ran.has(line));
    };
    const functions = new Map<string, readonly SourceFunction[]>();
    const functionsOf = async (file: string) => {
      let found = functions.get(file);
      if (!found) {
        try {
          found = readSyntax(file, (await readFileAt(repo, head, file)) ?? '').functions;
        } catch (error) {
          log('tests.unreadable_source', { target: projectKey, file, error: oneLine(error instanceof Error ? error.message : String(error)) });
          found = [];
        }
        functions.set(file, found);
      }
      return found;
    };
    const candidate = async (file: string, line: number, mustRun: readonly number[] = []): Promise<Candidate> => {
      const own = functionAt(await functionsOf(file), line) ?? { name: 'the code outside functions', startLine: 1, endLine: coverage[file]!.code.at(-1) ?? 1 };
      const all = await functionsOf(file);
      const untested = untestedIn(coverage[file]!).filter((other) => {
        const around = functionAt(all, other);
        return around ? around.startLine === own.startLine && around.name === own.name : own.name === 'the code outside functions';
      });
      return { task: createTask(target, file, own, untested, mustRun), size: untested.length };
    };

    /** The lines that still keep a rejected fix from being accepted, at `head`. */
    const blockedLines = async (issue: IssueRecord) => {
      const blocked: { file: string; line: number }[] = [];
      for (const { path, line } of issue.uncovered!.places) {
        const file = coverage[path];
        if (!file) return undefined;
        const now = await moveLine(repo, issue.uncovered!.commit, head, path, line);
        // A bracket or a comment goes with the code above it.
        const nearest = file.code.findLast((other) => other <= now) ?? file.code[0];
        if (nearest === undefined) return undefined;
        if (!file.run.includes(nearest)) blocked.push({ file: path, line: nearest });
      }
      return blocked;
    };

    const unblocked: string[] = [];
    const wanted = new Map<string, { file: string; line: number; mustRun: Set<number> }>();
    for (const issue of state.issues) {
      if (issue.target !== projectKey || issue.status !== 'rejected' || !issue.uncovered || issue.maxAttempts !== undefined) continue;
      const blocked = await blockedLines(issue);
      if (!blocked) continue;
      const [first] = blocked;
      if (!first) {
        unblocked.push(issue.key);
        continue;
      }
      if (!isOpen(first.file)) continue;
      const own = functionAt(await functionsOf(first.file), first.line);
      const id = JSON.stringify([first.file, own?.startLine]);
      const entry = wanted.get(id) ?? { ...first, mustRun: new Set<number>() };
      entry.mustRun.add(first.line);
      wanted.set(id, entry);
    }
    const isNew = ({ task }: Candidate) => !seen.has(task.key);
    const blocking = (await Promise.all([...wanted.values()].map(({ file, line, mustRun }) => candidate(file, line, [...mustRun])))).filter(isNew);

    const others = new Map<string, Candidate>();
    for (const [file, measured] of Object.entries(coverage)) {
      if (!isOpen(file)) continue;
      const all = await functionsOf(file);
      const done = new Set<SourceFunction>();
      for (const line of untestedIn(measured)) {
        const own = functionAt(all, line);
        if (!own || done.has(own)) continue;
        done.add(own);
        const found = await candidate(file, line);
        if (isNew(found)) others.set(found.task.key, found);
      }
    }
    const brokenFiles: BrokenFile[] = [...broken].map(([file, output]) => ({ target: projectKey, file, output }));
    return { unblocked, blocking, others: [...others.values()], brokenFiles };
  }

  return {
    async next(state, log) {
      const unblocked: string[] = [];
      const brokenFiles: BrokenFile[] = [];
      const blocking: Candidate[] = [];
      const others: Candidate[] = [];
      const untestedLeft: Record<string, number> = {};
      for (const target of targets) {
        const { projectKey } = target;
        if (!target.tests || unusable.has(projectKey)) continue;
        try {
          const found = await look(target, state, log);
          unblocked.push(...found.unblocked);
          brokenFiles.push(...found.brokenFiles);
          untestedLeft[projectKey] = found.others.length;
          const used = state.issues.filter((issue) => issue.test && issue.target === projectKey).length;
          if (used >= (limits?.[projectKey] ?? Infinity)) continue;
          blocking.push(...found.blocking);
          others.push(...found.others);
        } catch (error) {
          unusable.add(projectKey);
          log('tests.target_unusable', { target: projectKey, error: oneLine(error instanceof Error ? error.message : String(error)) });
        }
      }
      // Without an end, the run is over with its issues, so it only writes the tests that they need.
      const endless = state.watchUntil === undefined && limits === undefined;
      const [next] = [...blocking, ...(endless ? [] : others.toSorted(compareCandidates))];
      // A fix that can be tried again comes before the next test.
      return { ...(next && unblocked.length === 0 ? { task: next.task } : {}), unblocked, brokenFiles, untestedLeft };
    },
  };
}
