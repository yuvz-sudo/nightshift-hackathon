import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_ISSUES } from './crew.ts';
import type { FixerConfig } from './fixer.ts';
import type { PlannerConfig } from './planner.ts';
import { parseTargets, type Target } from './targets.ts';

const TARGETS_PATH = join(import.meta.dirname, '..', 'targets.json');
const DEFAULT_SONAR_URL = 'https://sonarcloud.io';
const DEFAULT_FIXER_TIMEOUT_SECONDS = 900;
const MAX_WATCH_HOURS = 72;

type Env = Record<string, string | undefined>;

/** A variable left empty, as in a copied `.env.example`, counts as not set. */
function optional(env: Env, name: string): string | undefined {
  return env[name]?.trim() || undefined;
}

function required(env: Env, name: string): string {
  const value = optional(env, name);
  if (value === undefined) throw new Error(`Set ${name} in the environment or in .env.`);
  return value;
}

export function loadTargets(path: string = TARGETS_PATH): Target[] {
  return parseTargets(readFileSync(path, 'utf8'));
}

/** The targets a new run plans: all, or those named in CREW_TARGETS. */
function chosenTargets(env: Env, targets: readonly Target[]): readonly Target[] {
  const names = optional(env, 'CREW_TARGETS')?.split(',').map((name) => name.trim()).filter(Boolean);
  if (!names) return targets;
  const unknown = names.find((name) => !targets.some((target) => target.projectKey === name));
  if (unknown !== undefined || names.length === 0) throw new Error('CREW_TARGETS must list project keys from targets.json, separated by commas.');
  return targets.filter((target) => names.includes(target.projectKey));
}

export function fixerConfig(env: Env = process.env): FixerConfig {
  const match = /^([a-z][a-z0-9_]*):(.+)$/.exec(required(env, 'CREW_FIXER_MODEL'));
  if (!match) throw new Error('CREW_FIXER_MODEL must look like service:model, for example ollama:qwen3-coder:latest.');
  const timeoutSeconds = Number(optional(env, 'CREW_FIXER_TIMEOUT_SECONDS') ?? DEFAULT_FIXER_TIMEOUT_SECONDS);
  if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 1) throw new Error('CREW_FIXER_TIMEOUT_SECONDS must be a whole number of seconds.');
  return { service: match[1]!, model: match[2]!, timeoutSeconds, knownSecrets: knownSecrets(env) };
}

/** The least time a new run stays on duty. Without CREW_WATCH_HOURS it ends when the queue is empty. */
export function watchMs(env: Env = process.env): number {
  const hours = Number(optional(env, 'CREW_WATCH_HOURS') ?? 0);
  if (!(hours >= 0 && hours <= MAX_WATCH_HOURS)) throw new Error(`CREW_WATCH_HOURS must be a number from 0 to ${MAX_WATCH_HOURS}.`);
  return hours * 60 * 60 * 1000;
}

/** The model that judges fixes. It can differ from the one that writes them. */
export function reviewerModel(env: Env = process.env): string {
  const model = optional(env, 'CREW_REVIEWER_MODEL') ?? required(env, 'CREW_MODEL');
  if (!/^[^:]+:.+/.test(model)) throw new Error('CREW_REVIEWER_MODEL must look like vendor:model, for example ollama:qwen3-coder:latest.');
  return model;
}

/** The crew's own secrets, which must never show up in a file. */
export function knownSecrets(env: Env = process.env): string[] {
  return [optional(env, 'SONAR_TOKEN')].filter((secret) => secret !== undefined);
}

export function plannerConfig(env: Env = process.env, targetsPath: string = TARGETS_PATH): PlannerConfig {
  const url = optional(env, 'SONAR_URL') ?? DEFAULT_SONAR_URL;
  const parsed = URL.canParse(url) ? new URL(url) : undefined;
  const local = parsed !== undefined && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  // Plain HTTP would send the token unencrypted. The value is not quoted: it could hold a password.
  if (!parsed || !(parsed.protocol === 'https:' || (local && parsed.protocol === 'http:')) || parsed.username || parsed.password) {
    throw new Error('SONAR_URL must be an https address without a user name or password.');
  }

  const token = optional(env, 'SONAR_TOKEN');
  if (token !== undefined && !/^[\x21-\x7e]+$/.test(token)) throw new Error('SONAR_TOKEN has characters a token cannot have.');

  const model = required(env, 'CREW_MODEL');
  if (!/^[^:]+:.+/.test(model)) throw new Error('CREW_MODEL must look like vendor:model, for example ollama:qwen3-coder:latest.');

  const maxIssues = Number(optional(env, 'CREW_MAX_ISSUES') ?? MAX_ISSUES);
  if (!Number.isInteger(maxIssues) || maxIssues < 1 || maxIssues > MAX_ISSUES) {
    throw new Error(`CREW_MAX_ISSUES must be a whole number from 1 to ${MAX_ISSUES}.`);
  }

  return {
    sonar: { url, organization: required(env, 'SONAR_ORGANIZATION'), token },
    targets: chosenTargets(env, loadTargets(targetsPath)),
    model,
    maxIssues,
    env,
  };
}
