import { join } from 'node:path';
import { createFixer, type FixerConfig } from '../src/fixer.ts';
import { createVerifier } from '../src/verifier.ts';
import { Workspace } from '../src/workspace.ts';
import type { ChildSetup } from './real-crew-child.ts';

/** The real fixer and verifier. Only Tirion, the model and the delays are replaced. */
export function realAgents(runDir: string, { control, targets, modelUrl }: ChildSetup, fixer: Partial<FixerConfig> = {}) {
  const workspace = new Workspace(runDir, targets);
  return {
    fixer: createFixer(workspace, {
      service: 'ollama',
      model: 'test-model',
      timeoutSeconds: 60,
      command: [process.execPath, join(import.meta.dirname, 'fake-tirion.ts'), control],
      outageDelaysMs: [5, 10],
      ...fixer,
    }),
    verifier: createVerifier(workspace, {
      model: 'ollama:test-model',
      env: { OLLAMA_HOST: modelUrl },
      confineChecks: false,
      outageDelaysMs: [5, 10],
    }),
  };
}
