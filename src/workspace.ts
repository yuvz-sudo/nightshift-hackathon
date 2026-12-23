import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { Coverage } from './coverage.ts';
import { readJson, writeFileAtomic, writeJsonAtomic } from './state.ts';
import { TargetUnusableError, type Target } from './targets.ts';

const REPO_ROOT = join(import.meta.dirname, '..');

export interface BaselineCheck {
  readonly name: string;
  readonly passed: boolean;
  readonly durationMs: number;
  /** Only for checks with a JUnit report. */
  readonly passedTests?: readonly string[];
  readonly failedTests?: readonly string[];
}

/** Written once the target's baseline is known. */
export interface PreparedTarget {
  /** Where the integration branch started. */
  readonly base: string;
  readonly baseline: readonly BaselineCheck[];
}

/** Where the files of one run live. The fixer and the verifier share nothing but these. */
export class Workspace {
  readonly runDir: string;
  /** Checkouts and Tirion's own files. Nothing in it is a record. */
  readonly workDir: string;
  /** The integration branch in every target. */
  readonly branch: string;
  readonly #targets: ReadonlyMap<string, Target>;

  constructor(runDir: string, targets: readonly Target[]) {
    this.runDir = realpathSync(runDir);
    this.workDir = join(this.runDir, 'work');
    this.branch = `nightshift/${basename(this.runDir)}`;
    this.#targets = new Map(targets.map((target) => [target.projectKey, target]));
    for (const folder of [this.workDir, join(this.runDir, 'diffs'), join(this.runDir, 'targets'), join(this.runDir, 'coverage')]) mkdirSync(folder, { recursive: true });
  }

  target(projectKey: string): Target {
    const target = this.#targets.get(projectKey);
    if (!target) throw new TargetUnusableError(`targets.json no longer lists ${projectKey}.`);
    return target;
  }

  /** The real path of the user's clone. */
  repo(projectKey: string): string {
    const path = resolve(REPO_ROOT, this.target(projectKey).clonePath);
    if (!existsSync(join(path, '.git'))) throw new TargetUnusableError(`There is no git clone at ${path}.`);
    return realpathSync(path);
  }

  /** The target's folder for checkouts. */
  folder(projectKey: string): string {
    const path = join(this.workDir, projectKey.replace(/[^\w.-]/g, '_'));
    mkdirSync(path, { recursive: true });
    return path;
  }

  /** The fixer's diff of one attempt. It stays after a rejection. */
  patchPath(key: string, attempt: number): string {
    // Keys can differ only in case, which file names on a Mac do not tell apart.
    const name = key === key.toUpperCase() ? key : `${key}-${createHash('sha256').update(key).digest('hex').slice(0, 8)}`;
    return join(this.runDir, 'diffs', `${name}.${attempt}.patch`);
  }

  /** What the checks run in one state of the code, named by its git tree. */
  readCoverage(tree: string): Coverage | undefined {
    return readJson<Coverage>(join(this.runDir, 'coverage', `${tree}.json`));
  }

  saveCoverage(tree: string, coverage: Coverage): void {
    writeFileAtomic(join(this.runDir, 'coverage', `${tree}.json`), JSON.stringify(coverage));
  }

  readPrepared(projectKey: string): PreparedTarget | undefined {
    return readJson<PreparedTarget>(this.#preparedPath(projectKey));
  }

  prepared(projectKey: string): PreparedTarget {
    const prepared = this.readPrepared(projectKey);
    if (!prepared) throw new Error(`Target ${projectKey} has no baseline yet.`);
    return prepared;
  }

  savePrepared(projectKey: string, prepared: PreparedTarget): void {
    writeJsonAtomic(this.#preparedPath(projectKey), prepared);
  }

  #preparedPath(projectKey: string): string {
    return join(this.runDir, 'targets', `${projectKey.replace(/[^\w.-]/g, '_')}.json`);
  }
}
