import { join } from 'node:path';
import type { Agents } from '../src/agents.ts';
import { createFixer, type FixerConfig } from '../src/fixer.ts';
import { createGitHub } from '../src/github.ts';
import { createPublisher } from '../src/publisher.ts';
import { createTestPlanner } from '../src/test-planner.ts';
import { createVerifier } from '../src/verifier.ts';
import { Workspace } from '../src/workspace.ts';
import { remotePath } from './fake-gh.ts';
import type { ChildSetup } from './real-crew-child.ts';

/** The real fixer, verifier and publisher. Only Tirion, `gh`, the servers and the delays are replaced. */
export function realAgents(runDir: string, { control, targets, modelUrl, sonarUrl, analysisLimitMs = 10_000, tests }: ChildSetup, fixer: Partial<FixerConfig> = {}): Pick<Agents, 'fixer' | 'verifier' | 'publisher' | 'testPlanner'> {
  const workspace = new Workspace(runDir, targets);
  const github = createGitHub({
    command: [process.execPath, join(import.meta.dirname, 'fake-gh.ts'), control],
    remoteUrl: (repository) => remotePath(control, repository),
  });
  const verifier = createVerifier(workspace, {
    model: 'ollama:test-model',
    env: { OLLAMA_HOST: modelUrl },
    confineChecks: false,
    outageDelaysMs: [5, 10],
    fetchBase: (clone, repository, branch) => github.fetchBranch(clone, repository, branch),
  });
  return {
    ...(tests === undefined ? {} : {
      testPlanner: createTestPlanner(workspace, {
        targets, readCode: (projectKey, log) => verifier.readCode(projectKey, log), ...(tests === true ? {} : { limits: tests }),
      }),
    }),
    fixer: createFixer(workspace, {
      service: 'ollama',
      model: 'test-model',
      timeoutSeconds: 60,
      command: [process.execPath, join(import.meta.dirname, 'fake-tirion.ts'), control],
      outageDelaysMs: [5, 10],
      ...fixer,
    }),
    verifier,
    ...(sonarUrl === undefined ? {} : {
      publisher: createPublisher(workspace, {
        github,
        sonar: { url: sonarUrl, organization: 'acme', retryDelaysMs: [] },
        remover: verifier,
        githubDelaysMs: [5, 10],
        analysisLimitMs,
        analysisDelaysMs: [20],
      }),
    }),
  };
}
