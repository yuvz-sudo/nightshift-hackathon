import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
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
import type { Agents } from './agents.ts';
import { EventLog, HEARTBEAT_MS } from './events.ts';
import { acquireLock } from './lock.ts';
import { StateStore, isFinished, readJson, writeJsonAtomic } from './state.ts';

const STEPS = ['planner', 'fixer', 'verifier', 'reporter'] as const;
type Step = (typeof STEPS)[number];

/** Omega's ceiling for loop passes, so also the most issues one run can hold. */
export const MAX_ISSUES = 1000;

/** Planner and reporter once, fixer and verifier once per issue. Omega's default of 64 stops at 31 issues. */
const MAX_SUPERSTEPS = 2 + 2 * MAX_ISSUES;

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
    // One issue per pass, until none is left unfinished.
    workflowLoopEdge('verifier', 'fixer', { until: { path: 'output.content.remaining', equals: 0 }, maxPasses: MAX_ISSUES }),
    { id: 'verifier-reporter', source: 'verifier', target: 'reporter' },
  ],
};

/**
 * The four steps. Each one decides what to do from the saved state, never from where the workflow
 * thinks it is, so a step replayed after a crash does not repeat finished work.
 */
function stepBodies(agents: Agents, store: StateStore, log: EventLog): Record<Step, () => Promise<JsonObject>> {
  const move = (...[key, to, reason]: Parameters<StateStore['move']>) => {
    store.move(key, to, reason);
    log.write('issue.moved', { issue: key, to, ...(reason === undefined ? {} : { reason }) });
  };
  const remaining = () => store.state.issues.filter((issue) => !isFinished(issue)).length;

  return {
    async planner() {
      if (!store.state.planned) {
        const { queue, skipped } = await agents.planner.plan((event, details) => log.write(event, details));
        if (queue.length > MAX_ISSUES) throw new Error(`The planner queued more than ${MAX_ISSUES} issues.`);
        store.setQueue(queue, skipped);
        log.write('queue.planned', {
          found: queue.length + skipped.length,
          queued: queue.length,
          skipped: skipped.length,
          issues: queue.map((issue) => issue.key),
          skippedIssues: skipped.map(({ key, reason }) => ({ issue: key, reason })),
        });
      }
      return { remaining: remaining() };
    },

    async fixer() {
      const issue = store.state.issues.find((candidate) => !isFinished(candidate));
      // An issue already in `verifying` was fixed before the interruption: it only needs verifying.
      if (issue && issue.status !== 'verifying') {
        if (issue.status === 'fixing') {
          log.write('issue.interrupted', { issue: issue.key });
          await agents.fixer.recreateWorktree(issue);
        } else {
          move(issue.key, 'fixing');
        }
        await agents.fixer.fix(issue);
        move(issue.key, 'verifying');
      }
      return { remaining: remaining() };
    },

    async verifier() {
      const issue = store.state.issues.find((candidate) => candidate.status === 'verifying');
      if (issue) {
        const verdict = await agents.verifier.verify(issue);
        move(issue.key, verdict.accepted ? 'accepted' : 'rejected', verdict.reason);
      }
      return { remaining: remaining() };
    },

    async reporter() {
      await agents.reporter.report(store.state);
      return { remaining: remaining() };
    },
  };
}

async function runWorkflow(agents: Agents, runDir: string, store: StateStore, log: EventLog): Promise<void> {
  const runtime = new OmegaRuntime();
  const bodies = stepBodies(agents, store, log);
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
  readonly agents: Agents;
  readonly heartbeatMs?: number;
}

/** Resumes the unfinished run if there is one, otherwise starts a new one. Returns its directory. */
export async function runCrew({ runsDir, agents, heartbeatMs = HEARTBEAT_MS }: CrewOptions): Promise<string> {
  mkdirSync(runsDir, { recursive: true });
  const release = acquireLock(join(runsDir, 'crew.lock'));
  try {
    const unfinished = findUnfinishedRun(runsDir);
    // Colons are not safe in file names everywhere.
    const runDir = unfinished?.runDir ?? join(runsDir, new Date().toISOString().replaceAll(':', '-'));
    if (!unfinished) mkdirSync(runDir);
    const store = unfinished?.store ?? StateStore.create(runDir);
    const log = new EventLog(join(runDir, 'events.jsonl'));
    if (unfinished) {
      store.recordRestart();
      log.write('run.restarted', { restarts: store.state.restarts, pid: process.pid });
    } else {
      log.write('run.started', { pid: process.pid });
    }

    const stopHeartbeat = log.startHeartbeat(heartbeatMs);
    try {
      await runWorkflow(agents, runDir, store, log);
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
