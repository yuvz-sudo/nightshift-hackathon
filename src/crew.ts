import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  AgentWorkflowRunner,
  OmegaRuntime,
  defineTool,
  workflowLoopEdge,
  type AgentWorkflow,
  type AgentWorkflowCheckpoint,
  type AgentWorkflowRunInput,
  type JsonObject,
} from '@future-agi/omega-core';
import type { Agents, FixOutcome, IssueContext, Plan, Verdict } from './agents.ts';
import { EventLog, HEARTBEAT_MS, type LogEvent } from './events.ts';
import { acquireLock } from './lock.ts';
import { MAX_ATTEMPTS, StateStore, isFinished, readJson, writeJsonAtomic } from './state.ts';
import { TargetUnusableError } from './targets.ts';

const STEPS = ['planner', 'fixer', 'verifier', 'reporter'] as const;
type Step = (typeof STEPS)[number];

/** Omega's ceiling for loop passes. Each attempt at an issue takes one. */
const MAX_PASSES = 1000;

/** The most issues one run can hold. */
export const MAX_ISSUES = MAX_PASSES / MAX_ATTEMPTS;

/** Planner and reporter once, fixer and verifier once per pass. Omega's default of 64 stops at 31 passes. */
const MAX_SUPERSTEPS = 2 + 2 * MAX_PASSES;

/** How often the crew reads SonarQube again while it has nothing to do. */
const RESCAN_MS = 15 * 60 * 1000;

/** The longest single sleep while watching, so a Mac that slept does not oversleep by much. */
const WATCH_SLEEP_MS = 60 * 1000;

/** Longer than a guard needs to notice that the crew was killed and to stop what it had started. */
const GUARD_STOP_MS = 1000;

export const crewWorkflow: AgentWorkflow = {
  id: 'nightshift-crew',
  name: 'Tech-debt night crew',
  version: '1',
  entryNodeIds: ['planner'],
  outputNodeId: 'reporter',
  nodes: STEPS.map((id) => ({ id, kind: 'tool', config: { tool: id } })),
  edges: [
    { id: 'planner-fixer', source: 'planner', target: 'fixer' },
    { id: 'fixer-verifier', source: 'fixer', target: 'verifier' },
    // One attempt at one issue per pass, until none is left unfinished.
    workflowLoopEdge('verifier', 'fixer', { until: { path: 'output.content.remaining', equals: 0 }, maxPasses: MAX_PASSES }),
    { id: 'verifier-reporter', source: 'verifier', target: 'reporter' },
  ],
};

/** What the crew does right now. Every heartbeat says it. */
interface Activity {
  mode: 'working' | 'watching';
}

const planDetails = ({ queue, skipped }: Plan) => ({
  found: queue.length + skipped.length,
  queued: queue.length,
  skipped: skipped.length,
  issues: queue.map((issue) => issue.key),
  skippedIssues: skipped.map(({ key, reason }) => ({ issue: key, reason })),
});

/**
 * The four steps. Each one decides what to do from the saved state, never from where the workflow
 * thinks it is, so a step replayed after a crash does not repeat finished work.
 */
function stepBodies(agents: Agents, store: StateStore, log: EventLog, activity: Activity, rescanMs: number): Record<Step, () => Promise<JsonObject>> {
  const logEvent: LogEvent = (event, details) => log.write(event, details);
  const move = (...[key, to, details = {}]: Parameters<StateStore['move']>) => {
    store.move(key, to, details);
    const issue = store.issue(key);
    log.write('issue.moved', { issue: key, to, attempt: issue.attempts, ...details });
    if (isFinished(issue)) {
      log.write('issue.finished', { issue: key, target: issue.target, status: to, attempts: issue.attempts, timesMs: issue.timesMs });
    }
  };
  const remaining = () => store.state.issues.filter((issue) => !isFinished(issue)).length;
  const contextOf = (key: string): IssueContext => ({ log: logEvent, addTime: (phase, ms) => store.addTime(key, phase, ms) });
  const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

  const skipTarget = (target: string, error: unknown) => {
    const reason = `The target cannot be used: ${messageOf(error)}`;
    log.write('target.skipped', { target, reason, issues: store.skipTarget(target, reason) });
  };
  /** Whether the target can be worked on. If not, its issues leave the queue. */
  const prepare = async (target: string): Promise<boolean> => {
    try {
      await agents.verifier.prepareTarget(target, logEvent);
      return true;
    } catch (error) {
      skipTarget(target, error);
      return false;
    }
  };

  const scanAgain = async () => {
    try {
      const seen = store.seen();
      const plan = await agents.planner.plan(logEvent, { seen, queued: store.state.issues.length });
      const fresh: Plan = { queue: plan.queue.filter(({ key }) => !seen.has(key)), skipped: plan.skipped.filter(({ key }) => !seen.has(key)) };
      store.addToQueue(fresh.queue, fresh.skipped);
      log.write('watch.scanned', planDetails(fresh));
    } catch (error) {
      // SonarQube may answer again at the next scan.
      log.write('watch.scan_failed', { error: messageOf(error) });
    }
    store.recordScan();
  };

  /** With an empty queue, stays on duty until a scan finds new issues or the watch is over. */
  const watch = async () => {
    const { watchUntil } = store.state;
    const end = watchUntil === undefined ? 0 : Date.parse(watchUntil);
    if (remaining() > 0 || Date.now() >= end) return;
    activity.mode = 'watching';
    log.write('watch.started', { until: watchUntil });
    while (remaining() === 0 && Date.now() < end) {
      const nextScan = Date.parse(store.state.lastScanAt ?? store.state.startedAt) + rescanMs;
      const wait = Math.min(nextScan, end) - Date.now();
      if (wait > 0) await sleep(Math.min(wait, WATCH_SLEEP_MS));
      else await scanAgain();
    }
    activity.mode = 'working';
    log.write('watch.ended', { reason: remaining() > 0 ? 'new issues' : 'the watch is over', newIssues: remaining() });
  };

  /** The issue this process itself sent back to `fixing`. Any other one found there was interrupted. */
  let retrying: string | undefined;

  return {
    async planner() {
      if (!store.state.planned) {
        const { queue, skipped } = await agents.planner.plan(logEvent);
        if (queue.length > MAX_ISSUES) throw new Error(`The planner queued more than ${MAX_ISSUES} issues.`);
        store.setQueue(queue, skipped);
        log.write('queue.planned', planDetails({ queue, skipped }));
      }
      return { remaining: remaining() };
    },

    async fixer() {
      // Not while an issue is in `verifying`: its commit can be on the branch before it counts as accepted.
      if (!store.state.issues.some((issue) => issue.status === 'verifying')) await agents.publisher?.publishDue(store, logEvent);
      for (;;) {
        const issue = store.state.issues.find((candidate) => !isFinished(candidate));
        // An issue already in `verifying` was fixed before the interruption: it only needs verifying.
        if (!issue || issue.status === 'verifying') break;
        const { key, target } = issue;
        if (!(await prepare(target))) continue;

        const interrupted = issue.status === 'fixing' && key !== retrying;
        retrying = undefined;
        if (interrupted) log.write('issue.interrupted', { issue: key });
        if (issue.status === 'queued') move(key, 'fixing');
        let outcome: FixOutcome;
        try {
          if (interrupted) await agents.fixer.recreateWorktree(store.issue(key));
          outcome = await agents.fixer.fix(store.issue(key), contextOf(key));
        } catch (error) {
          if (error instanceof TargetUnusableError) {
            skipTarget(target, error);
            continue;
          }
          outcome = { fixed: false, reason: `The fixer failed: ${messageOf(error)}` };
        }
        if (outcome.fixed) move(key, 'verifying');
        else if (outcome.coveredBy) move(key, 'already_fixed', { reason: outcome.reason, coveredBy: outcome.coveredBy });
        else move(key, 'rejected', { reason: outcome.reason });
        break;
      }
      return { remaining: remaining() };
    },

    async verifier() {
      const issue = store.state.issues.find((candidate) => candidate.status === 'verifying');
      if (issue && (await prepare(issue.target))) {
        const { key, attempts } = issue;
        let verdict: Verdict;
        try {
          verdict = await agents.verifier.verify(issue, contextOf(key));
        } catch (error) {
          verdict = { accepted: false, reason: `The verifier failed: ${messageOf(error)}` };
        }
        const { accepted, reason = 'No reason given.', final = false, commit, sonarqube, evidence } = verdict;
        if (accepted) {
          move(key, 'accepted', {
            ...(commit === undefined ? {} : { commit }),
            ...(sonarqube === undefined ? {} : { sonarqube }),
            ...(evidence === undefined ? {} : { evidence }),
          });
        } else if (!final && attempts < MAX_ATTEMPTS) {
          move(key, 'fixing', { reason });
          retrying = key;
        } else {
          move(key, 'rejected', { reason });
        }
      }
      await agents.publisher?.publishDue(store, logEvent);
      // Here and not in a step of its own, so that hours of watching use up no pass of the loop.
      await watch();
      return { remaining: remaining() };
    },

    async reporter() {
      await agents.reporter.report(store.state, logEvent);
      return { remaining: remaining() };
    },
  };
}

async function runWorkflow(agents: Agents, runDir: string, store: StateStore, log: EventLog, activity: Activity, rescanMs: number): Promise<void> {
  const runtime = new OmegaRuntime();
  const bodies = stepBodies(agents, store, log, activity, rescanMs);
  for (const step of STEPS) {
    runtime.tools.register(
      defineTool({
        name: step,
        description: `The ${step} step of the night crew.`,
        inputSchema: { type: 'object', properties: {} },
        async execute() {
          log.write('step.started', { step });
          try {
            const output = await bodies[step]();
            log.write('step.finished', { step });
            return output;
          } catch (error) {
            log.write('step.failed', { step, error: error instanceof Error ? error.message : String(error) });
            throw error;
          }
        },
      }),
    );
  }

  const checkpointPath = join(runDir, 'checkpoint.json');
  const runner = new AgentWorkflowRunner({
    runtime,
    // The state file is what prevents repeated work. Omega's journal would refuse to replay an interrupted step.
    journal: false,
    durability: 'sync',
    maxSupersteps: MAX_SUPERSTEPS,
    onCheckpoint: (checkpoint) => writeJsonAtomic(checkpointPath, checkpoint),
  });
  const input: AgentWorkflowRunInput = { input: {} };
  const checkpoint = readJson<AgentWorkflowCheckpoint>(checkpointPath);
  const output = checkpoint
    ? await runner.resume(crewWorkflow, input, { checkpoint })
    : await runner.run(crewWorkflow, input);
  if (output.status !== 'succeeded') {
    const failed = output.steps.findLast((step) => step.status === 'failed');
    throw new Error(`The crew stopped with status ${output.status}: ${failed?.error ?? JSON.stringify(output.output)}`);
  }
  const left = store.state.issues.filter((issue) => !isFinished(issue)).length;
  if (left > 0) throw new Error(`The workflow ended with ${left} unfinished issues.`);
}

/** The newest run that has not completed, if any. */
function findUnfinishedRun(runsDir: string): { runDir: string; store: StateStore } | undefined {
  const names = readdirSync(runsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .reverse();
  for (const name of names) {
    const runDir = join(runsDir, name);
    const store = StateStore.load(runDir);
    if (store?.state.status === 'running') return { runDir, store };
  }
  return undefined;
}

export interface CrewOptions {
  readonly runsDir: string;
  /** A function gets the run's directory, for agents that keep files there. */
  readonly agents: Agents | ((runDir: string) => Agents);
  readonly heartbeatMs?: number;
  /** The least time a new run stays on duty. A resumed run keeps the end it was started with. */
  readonly watchMs?: number;
  readonly rescanMs?: number;
}

/** Resumes the unfinished run if there is one, otherwise starts a new one. Returns its directory. */
export async function runCrew({ runsDir, agents, heartbeatMs = HEARTBEAT_MS, watchMs = 0, rescanMs = RESCAN_MS }: CrewOptions): Promise<string> {
  mkdirSync(runsDir, { recursive: true });
  const release = acquireLock(join(runsDir, 'crew.lock'));
  try {
    const unfinished = findUnfinishedRun(runsDir);
    // Colons are not safe in file names everywhere.
    const runDir = unfinished?.runDir ?? join(runsDir, new Date().toISOString().replaceAll(':', '-'));
    if (!unfinished) mkdirSync(runDir);
    const store = unfinished?.store ?? StateStore.create(runDir, watchMs);
    const log = new EventLog(join(runDir, 'events.jsonl'));
    if (unfinished) {
      store.recordRestart();
      log.write('run.restarted', { restarts: store.state.restarts, pid: process.pid });
      await sleep(GUARD_STOP_MS);
    } else {
      const { watchUntil } = store.state;
      log.write('run.started', { pid: process.pid, ...(watchUntil === undefined ? {} : { watchUntil }) });
    }

    const activity: Activity = { mode: 'working' };
    const stopHeartbeat = log.startHeartbeat(heartbeatMs, () => ({ ...activity }));
    try {
      await runWorkflow(typeof agents === 'function' ? agents(runDir) : agents, runDir, store, log, activity, rescanMs);
      store.complete();
      log.write('run.completed');
    } catch (error) {
      log.write('run.failed', { error: error instanceof Error ? error.message : String(error) });
      throw error;
    } finally {
      stopHeartbeat();
    }
    return runDir;
  } finally {
    release();
  }
}
