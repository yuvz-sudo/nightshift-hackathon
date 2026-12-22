import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_ISSUES } from './crew.ts';
import type { PlannerConfig, Target } from './planner.ts';

const TARGETS_PATH = join(import.meta.dirname, '..', 'targets.json');
const DEFAULT_SONAR_URL = 'https://sonarcloud.io';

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

export function parseTargets(json: string): Target[] {
  const value: unknown = JSON.parse(json);
  const isTarget = (item: unknown): item is Target => {
    const { projectKey, skipRulePrefixes } = (item ?? {}) as Partial<Record<keyof Target, unknown>>;
    return (
      typeof projectKey === 'string' && projectKey !== '' &&
      Array.isArray(skipRulePrefixes) && skipRulePrefixes.every((prefix) => typeof prefix === 'string' && prefix !== '')
    );
  };
  if (!Array.isArray(value) || value.length === 0 || !value.every(isTarget)) {
    throw new Error('targets.json must list targets, each with a "projectKey" and a "skipRulePrefixes" list.');
  }
  if (new Set(value.map((target) => target.projectKey)).size !== value.length) {
    throw new Error('targets.json lists a project twice.');
  }
  return value;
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
    targets: parseTargets(readFileSync(targetsPath, 'utf8')),
    model,
    maxIssues,
    env,
  };
}
