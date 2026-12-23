import { setTimeout as sleep } from 'node:timers/promises';
import type { LogEvent } from './events.ts';
import type { Issue } from './state.ts';
import { withoutTrailingSlashes } from './text.ts';

/** The API's own limits: page size, and results reachable by paging. */
const PAGE_SIZE = 500;
const MAX_RESULTS = 10_000;

/** Growing waits, about five minutes in total: Sonar asks callers to wait "a few minutes" after a 429. */
const RETRY_DELAYS_MS = [5_000, 10_000, 20_000, 40_000, 80_000, 120_000];
const REQUEST_TIMEOUT_MS = 30_000;

export interface SonarConfig {
  /** Server root, for example `https://sonarcloud.io`. */
  readonly url: string;
  readonly organization: string;
  /** Public projects can be read without one. */
  readonly token?: string | undefined;
  readonly retryDelaysMs?: readonly number[];
  readonly pageSize?: number;
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Sonar writes effort as `5min`, `1h`, `2h30min` or `1d` (a working day of 8 hours). */
export function parseEffort(effort: unknown): number | undefined {
  const match = typeof effort === 'string' ? /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)min)?$/.exec(effort) : null;
  if (!match?.[0]) return undefined;
  return Number(match[1] ?? 0) * 480 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
}

function parseIssue(raw: unknown, projectKey: string): Issue {
  const issue = isObject(raw) ? raw : {};
  const text = (field: string): string => {
    const value = issue[field];
    if (typeof value !== 'string') throw new Error(`SonarQube returned an issue without a valid "${field}".`);
    return value;
  };
  // The key becomes part of file names and commit messages.
  if (!/^[\w-]+$/.test(text('key'))) throw new Error('SonarQube returned an issue with an unexpected key.');
  const component = text('component');
  const range = isObject(issue.textRange) ? issue.textRange : {};
  const startLine = range.startLine ?? issue.line;
  const endLine = range.endLine ?? startLine;
  const effortMinutes = parseEffort(issue.effort);
  return {
    key: text('key'),
    target: projectKey,
    rule: text('rule'),
    message: text('message'),
    file: component.startsWith(`${projectKey}:`) ? component.slice(projectKey.length + 1) : '',
    ...(typeof startLine === 'number' ? { startLine } : {}),
    ...(typeof endLine === 'number' ? { endLine } : {}),
    ...(typeof range.startOffset === 'number' ? { startColumn: range.startOffset } : {}),
    ...(typeof range.endOffset === 'number' ? { endColumn: range.endOffset } : {}),
    severity: text('severity'),
    type: text('type'),
    ...(effortMinutes === undefined ? {} : { effortMinutes }),
  };
}

function explain(status: number, projectKey: string, hasToken: boolean): string {
  switch (status) {
    case 401:
      return hasToken
        ? 'SonarQube refused SONAR_TOKEN (401). It may be wrong, expired or for another region.'
        : 'SonarQube needs a token for this request (401). Set SONAR_TOKEN.';
    case 403:
      return `No permission to read project ${projectKey} (403). ${hasToken ? 'Check the access of SONAR_TOKEN' : 'Set SONAR_TOKEN'}.`;
    case 404:
      return `Project ${projectKey} was not found (404). Check targets.json and SONAR_URL.`;
    default:
      return `SonarQube answered ${status} for project ${projectKey}.`;
  }
}

/** Only the code: the message of a fetch error can quote the request, token included. */
function networkErrorCode(error: unknown): string {
  const cause = error instanceof Error ? error.cause : undefined;
  if (isObject(cause) && typeof cause.code === 'string') return cause.code;
  return error instanceof Error ? error.name : 'unknown';
}

async function getJson(config: SonarConfig, path: string, params: Record<string, string>, projectKey: string, log: LogEvent): Promise<Json> {
  const { token, retryDelaysMs = RETRY_DELAYS_MS } = config;
  const url = `${withoutTrailingSlashes(config.url)}/${path}?${new URLSearchParams(params).toString()}`;
  for (let attempt = 0; ; attempt++) {
    let problem: string;
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const body = await response.text();
      if (response.ok) {
        // Everything read from the server passes here, so an echoed token can never reach state or logs.
        return parseBody(token ? body.replaceAll(token, '[redacted]') : body);
      }
      if (response.status !== 429 && response.status < 500) {
        throw new SonarError(explain(response.status, projectKey, Boolean(token)));
      }
      problem = `HTTP ${response.status}`;
    } catch (error) {
      if (error instanceof SonarError) throw error;
      problem = `network error ${networkErrorCode(error)}`;
    }
    const delayMs = retryDelaysMs[attempt];
    if (delayMs === undefined) {
      throw new SonarError(`SonarQube did not answer for project ${projectKey} after ${attempt + 1} attempts: ${problem}.`);
    }
    log('sonar.waiting', { target: projectKey, problem, attempt: attempt + 1, delayMs });
    await sleep(delayMs);
  }
}

class SonarError extends Error {}

function parseBody(body: string): Json {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    // The parser's message quotes the body, so it is not passed on.
  }
  if (!isObject(value)) throw new SonarError('SonarQube did not answer with a JSON object. Check SONAR_URL.');
  return value;
}

/** Every open issue on the default branch of one project. */
export async function fetchOpenIssues(config: SonarConfig, projectKey: string, log: LogEvent): Promise<Issue[]> {
  // The issue search answers 200 with no issues for a project that does not exist. This call answers 404.
  await getJson(config, 'api/components/show', { component: projectKey }, projectKey, log);
  return searchOpenIssues(config, projectKey, {}, log);
}

export interface PullRequestAnalysis {
  /** The commit SonarQube analysed. It can be older than the branch. */
  readonly commit: string;
  /** SonarQube's own word, `OK` or `ERROR`. Anything else is no verdict. */
  readonly gate: string;
  readonly date: string;
}

/** The newest analysis of a pull request, or undefined when there is none yet. */
export async function readPullRequestAnalysis(config: SonarConfig, projectKey: string, number: number, log: LogEvent): Promise<PullRequestAnalysis | undefined> {
  const body = await getJson(config, 'api/project_pull_requests/list', { project: projectKey }, projectKey, log);
  if (!Array.isArray(body.pullRequests)) throw new Error('SonarQube listed pull requests in an unexpected format.');
  const entry = (body.pullRequests as unknown[]).filter(isObject).find(({ key }) => key === String(number));
  const commit = isObject(entry?.commit) ? entry.commit.sha : undefined;
  if (!entry || typeof commit !== 'string') return undefined;
  const gate = isObject(entry.status) ? entry.status.qualityGateStatus : undefined;
  return { commit, gate: typeof gate === 'string' ? gate : 'NONE', date: typeof entry.analysisDate === 'string' ? entry.analysisDate : '' };
}

export interface FailedCondition {
  /** SonarQube's name for what was measured, such as `new_security_rating`. */
  readonly metric: string;
  readonly text: string;
}

/** Which conditions of the quality gate a pull request fails. */
export async function readFailedConditions(config: SonarConfig, projectKey: string, number: number, log: LogEvent): Promise<FailedCondition[]> {
  const { projectStatus } = await getJson(config, 'api/qualitygates/project_status', { projectKey, pullRequest: String(number) }, projectKey, log);
  if (!isObject(projectStatus) || !Array.isArray(projectStatus.conditions)) throw new Error('SonarQube described the quality gate in an unexpected format.');
  return (projectStatus.conditions as unknown[]).filter(isObject).filter(({ status }) => status === 'ERROR').map(({ metricKey, actualValue, errorThreshold }) => ({
    metric: String(metricKey),
    text: `${String(metricKey)} is ${String(actualValue)}, the limit is ${String(errorThreshold)}`,
  }));
}

/** The open issues that a pull request adds. */
export function fetchPullRequestIssues(config: SonarConfig, projectKey: string, number: number, log: LogEvent): Promise<Issue[]> {
  return searchOpenIssues(config, projectKey, { pullRequest: String(number) }, log);
}

/** Whether SonarQube has analysed exactly this commit on the default branch. */
export async function isAnalysed(config: SonarConfig, projectKey: string, commit: string, log: LogEvent): Promise<boolean> {
  const body = await getJson(config, 'api/project_analyses/search', { project: projectKey, ps: '100' }, projectKey, log);
  if (!Array.isArray(body.analyses)) throw new Error('SonarQube listed analyses in an unexpected format.');
  return (body.analyses as unknown[]).some((analysis) => isObject(analysis) && analysis.revision === commit);
}

/** Which of these issues SonarQube reports as closed because the code was fixed. */
export async function readClosedIssues(config: SonarConfig, projectKey: string, keys: readonly string[], log: LogEvent): Promise<Set<string>> {
  const closed = new Set<string>();
  const size = 50;
  for (let start = 0; start < keys.length; start += size) {
    const params = { componentKeys: projectKey, organization: config.organization, issues: keys.slice(start, start + size).join(','), ps: '100' };
    const body = await getJson(config, 'api/issues/search', params, projectKey, log);
    if (!Array.isArray(body.issues)) throw new Error('SonarQube answered the issue search in an unexpected format.');
    for (const issue of (body.issues as unknown[]).filter(isObject)) {
      if (typeof issue.key === 'string' && issue.issueStatus === 'FIXED') closed.add(issue.key);
    }
  }
  return closed;
}

async function searchOpenIssues(config: SonarConfig, projectKey: string, filter: Record<string, string>, log: LogEvent): Promise<Issue[]> {
  const pageSize = config.pageSize ?? PAGE_SIZE;
  const issues = new Map<string, Issue>();
  for (let page = 1, total = Infinity; (page - 1) * pageSize < total; page++) {
    const body = await getJson(
      config,
      'api/issues/search',
      {
        componentKeys: projectKey,
        organization: config.organization,
        issueStatuses: 'OPEN,CONFIRMED',
        ...filter,
        ps: String(pageSize),
        p: String(page),
      },
      projectKey,
      log,
    );
    const paging = isObject(body.paging) ? body.paging : {};
    if (typeof paging.total !== 'number' || !Array.isArray(body.issues)) {
      throw new Error('SonarQube answered the issue search in an unexpected format.');
    }
    total = paging.total;
    if (total > MAX_RESULTS) {
      throw new Error(`Project ${projectKey} has ${total} open issues; SonarQube only lists the first ${MAX_RESULTS}.`);
    }
    for (const raw of body.issues) {
      const issue = parseIssue(raw, projectKey);
      issues.set(issue.key, issue);
    }
    // An analysis finishing between two pages can shift issues across them.
    if ((page * pageSize >= total) && issues.size !== total) {
      log('sonar.incomplete', { target: projectKey, expected: total, read: issues.size });
    }
  }
  return [...issues.values()];
}
