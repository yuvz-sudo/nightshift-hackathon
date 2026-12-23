import { isAbsolute, normalize } from 'node:path';
import { isOwned } from './github.ts';

export interface InstallStep {
  readonly command: readonly string[];
  /** Folder inside the repository. Defaults to its root. */
  readonly cwd?: string;
}

/**
 * How to see which lines a check runs. `v8` is built into Node and reaches every Node process of the
 * check. `coverage.py` needs a command that writes its JSON report, relative to `cwd`.
 */
export type CoverageSource = { readonly tool: 'v8' } | { readonly tool: 'coverage.py'; readonly report: string };

export interface Check extends InstallStep {
  readonly name: string;
  /** The check only says something about files under these paths. Defaults to all allowed paths. */
  readonly paths?: readonly string[];
  /** A JUnit report the command writes, relative to `cwd`. Tests are then compared one by one. */
  readonly junit?: string;
  /** Without it, the check proves nothing about the lines a fix changes. */
  readonly coverage?: CoverageSource;
}

/** How tests are added. Without it, the crew writes no tests for the target. */
export interface TestSettings {
  /** The name of the check that runs these tests. It needs coverage, which shows what is untested. */
  readonly check: string;
  /** Where a new test file goes. `{name}` is filled in by the crew. */
  readonly file: string;
  /** Runs only the new file, in the folder of the check. `{file}` is its path there. */
  readonly command: readonly string[];
  /** Existing files that show the test writer how tests look here. */
  readonly examples: readonly string[];
}

export interface Target {
  readonly projectKey: string;
  /** The user's clone. Relative paths start at this repository. */
  readonly clonePath: string;
  readonly defaultBranch: string;
  /** Folders the crew may change, each ending in `/`. Issues elsewhere are never queued. */
  readonly allowedPaths: readonly string[];
  /** Issues of rules starting with one of these are never queued. */
  readonly skipRulePrefixes: readonly string[];
  readonly install: readonly InstallStep[];
  /** On GitHub, as `owner/name`. Without it, fixes stay on the local branch. */
  readonly repository?: string;
  /** Whether the crew merges a pull request that SonarQube passed, or leaves it for a person. */
  readonly mergeWhenPassed?: boolean;
  readonly checks: readonly Check[];
  readonly tests?: TestSettings;
}

/** The target cannot be worked on. The crew skips it and goes on with the next one. */
export class TargetUnusableError extends Error {}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
const isInside = (path: unknown): path is string => isText(path) && !isAbsolute(path) && !normalize(path).startsWith('..');
const isFolderList = (value: unknown): value is string[] =>
  isTextList(value) && value.length > 0 && value.every((path) => isInside(path) && path.endsWith('/') && normalize(path) === path);

function isStep(value: unknown): boolean {
  return isObject(value) && isTextList(value.command) && value.command.length > 0 && (value.cwd === undefined || isInside(value.cwd));
}

const isCoverage = (value: unknown): boolean =>
  isObject(value) && (value.tool === 'v8' || (value.tool === 'coverage.py' && isInside(value.report)));

function isCheck(value: unknown): boolean {
  return (
    isStep(value) && isObject(value) && isText(value.name) &&
    (value.paths === undefined || isFolderList(value.paths)) &&
    (value.junit === undefined || isInside(value.junit)) &&
    (value.coverage === undefined || isCoverage(value.coverage))
  );
}

function isTests(value: unknown, checks: unknown): boolean {
  if (!isObject(value) || !Array.isArray(checks)) return false;
  return (
    (checks as unknown[]).some((check) => isObject(check) && check.name === value.check && check.coverage !== undefined) &&
    isInside(value.file) && value.file.includes('{name}') &&
    isTextList(value.command) && value.command.some((part) => part.includes('{file}')) &&
    isTextList(value.examples) && value.examples.every(isInside)
  );
}

function problemWith(target: unknown): string | undefined {
  if (!isObject(target)) return 'each target must be an object';
  if (!isText(target.projectKey)) return 'each target needs a "projectKey"';
  const rules: readonly (readonly [string, boolean])[] = [
    ['clonePath', isText(target.clonePath)],
    ['defaultBranch', isText(target.defaultBranch)],
    ['allowedPaths', isFolderList(target.allowedPaths)],
    ['skipRulePrefixes', isTextList(target.skipRulePrefixes)],
    ['repository', target.repository === undefined || (isText(target.repository) && isOwned(target.repository))],
    ['mergeWhenPassed', target.repository === undefined ? target.mergeWhenPassed === undefined : typeof target.mergeWhenPassed === 'boolean'],
    ['install', Array.isArray(target.install) && target.install.every(isStep)],
    ['checks', Array.isArray(target.checks) && target.checks.length > 0 && target.checks.every(isCheck)],
    ['tests', target.tests === undefined || isTests(target.tests, target.checks)],
  ];
  const wrong = rules.find(([, valid]) => !valid);
  return wrong && `${target.projectKey} has no valid "${wrong[0]}"`;
}

export function parseTargets(json: string): Target[] {
  const value: unknown = JSON.parse(json);
  if (!Array.isArray(value) || value.length === 0) throw new Error('targets.json must list targets.');
  for (const target of value) {
    const problem = problemWith(target);
    if (problem) throw new Error(`targets.json: ${problem}.`);
  }
  const targets = value as Target[];
  if (new Set(targets.map((target) => target.projectKey)).size !== targets.length) {
    throw new Error('targets.json lists a project twice.');
  }
  return targets;
}
