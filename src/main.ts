import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fixerConfig, knownSecrets, loadTargets, plannerConfig, reviewerModel, watchMs } from './config.ts';
import { runCrew } from './crew.ts';
import { createFixer } from './fixer.ts';
import { createGitHub, GITHUB_DELAYS_MS, withRetries } from './github.ts';
import { createPlanner } from './planner.ts';
import { createPublisher } from './publisher.ts';
import { programPath } from './programs.ts';
import { createReporter } from './reporter.ts';
import { createTestPlanner } from './test-planner.ts';
import { createVerifier } from './verifier.ts';
import { Workspace } from './workspace.ts';

/** Without Tirion every issue would be rejected, so the run does not start. */
function requireTirion(): void {
  const tirion = programPath('tirion');
  try {
    execFileSync(tirion, ['--version'], { stdio: 'ignore' });
  } catch (error) {
    throw new Error('Tirion cannot be started. Check that `tirion --version` works.', { cause: error });
  }
}

const runsDir = join(import.meta.dirname, '..', 'runs');
// Omega encrypts its session store with a key it keeps here. By default that would be the user's home folder.
process.env.OMEGA_HOME ??= join(runsDir, '.omega');

try {
  const planning = plannerConfig();
  const fixing = fixerConfig();
  const { model, env } = planning;
  const reviewer = reviewerModel();
  // All of them, because a resumed run can hold targets that CREW_TARGETS leaves out now.
  const targets = loadTargets();
  requireTirion();
  const github = createGitHub();
  if (targets.some((target) => target.repository !== undefined)) await github.checkSignIn();
  const runDir = await runCrew({
    runsDir,
    watchMs: watchMs(),
    agents: (dir) => {
      const workspace = new Workspace(dir, targets);
      const secrets = knownSecrets();
      const verifier = createVerifier(workspace, {
        model,
        reviewerModel: reviewer,
        env,
        knownSecrets: secrets,
        fetchBase: (clone, repository, branch, log) => withRetries(GITHUB_DELAYS_MS, log, () => github.fetchBranch(clone, repository, branch)),
      });
      return {
        planner: createPlanner(planning),
        testPlanner: createTestPlanner(workspace, {
          targets: targets.filter(({ projectKey }) => planning.targets.some((target) => target.projectKey === projectKey)),
          readCode: (projectKey, log) => verifier.readCode(projectKey, log),
        }),
        fixer: createFixer(workspace, fixing),
        verifier,
        publisher: createPublisher(workspace, { github, sonar: planning.sonar, remover: verifier, knownSecrets: secrets }),
        reporter: createReporter({ runDir: dir, model, env, knownSecrets: secrets }),
      };
    },
  });
  console.log(`Run completed: ${runDir}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
