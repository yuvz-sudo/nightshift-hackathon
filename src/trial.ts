// Usage: npm run trial -- <project key>=<number of test tasks> ...
// Writes and proves a few tests without reading SonarQube's issues and without pushing anything.
import { join } from 'node:path';
import { fixerConfig, knownSecrets, loadTargets, plannerConfig, reviewerModel } from './config.ts';
import { runCrew } from './crew.ts';
import { createFixer } from './fixer.ts';
import { createReporter } from './reporter.ts';
import { StateStore } from './state.ts';
import { createTestPlanner } from './test-planner.ts';
import { createVerifier } from './verifier.ts';
import { Workspace } from './workspace.ts';

const runsDir = join(import.meta.dirname, '..', 'runs');
process.env.OMEGA_HOME ??= join(runsDir, '.omega');

try {
  const targets = loadTargets();
  const limits = Object.fromEntries(process.argv.slice(2).map((arg) => {
    const [key = '', number = ''] = arg.split('=');
    const count = Number(number);
    if (!targets.some(({ projectKey }) => projectKey === key) || !Number.isInteger(count) || count < 1) {
      throw new Error('Usage: npm run trial -- <project key>=<number of test tasks> ...');
    }
    return [key, count];
  }));
  if (Object.keys(limits).length === 0) throw new Error('Usage: npm run trial -- <project key>=<number of test tasks> ...');
  const { model, env } = plannerConfig();
  const secrets = knownSecrets();
  // In a folder of its own, so that a trial and a real run never resume each other.
  const runDir = await runCrew({
    runsDir: join(runsDir, 'trials'),
    agents: (dir) => {
      const workspace = new Workspace(dir, targets);
      const verifier = createVerifier(workspace, { model, reviewerModel: reviewerModel(), env, knownSecrets: secrets });
      return {
        planner: { plan: () => Promise.resolve({ queue: [], skipped: [] }) },
        testPlanner: createTestPlanner(workspace, { targets: targets.filter(({ projectKey }) => projectKey in limits), readCode: (projectKey, log) => verifier.readCode(projectKey, log), limits }),
        fixer: createFixer(workspace, fixerConfig()),
        verifier,
        reporter: createReporter({ runDir: dir, model, env, knownSecrets: secrets }),
      };
    },
  });
  const { issues, untestedLeft = {} } = StateStore.load(runDir)!.state;
  for (const { key, status, file, message, reason, proof, attempts, timesMs } of issues) {
    console.log(JSON.stringify({ key, status, file, message, attempts, proof, reason, timesMs }, null, 2));
  }
  console.log('Untested functions left:', untestedLeft);
  console.log(`Trial finished: ${runDir}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
