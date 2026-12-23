// Has SonarQube judge the accepted fixes in a pull request, and merges only what it passed.
import { setTimeout as sleep } from 'node:timers/promises';
import type { FixRemover, Publisher } from './agents.ts';
import type { LogEvent } from './events.ts';
import { GITHUB_DELAYS_MS, GitHubError, withRetries, type GitHub, type PullRequest } from './github.ts';
import { blameLines, listFixCommits, resolveCommit } from './git.ts';
import { oneLine } from './planner.ts';
import { redactSecrets } from './secrets.ts';
import {
  fetchPullRequestIssues, isAnalysed, readClosedIssues, readFailedConditions, readPullRequestAnalysis, type FailedCondition, type SonarConfig,
} from './sonar.ts';
import { isFinished, type GateCheck, type Issue, type IssueRecord, type Publication, type StateStore } from './state.ts';
import type { Workspace } from './workspace.ts';

/** How many accepted fixes and tests make a pull request due before the target's queue has ended. */
export const FIXES_PER_PULL_REQUEST = 10;

export const PASSED = 'passed by SonarQube';

const ANALYSIS_LIMIT_MS = 30 * 60_000;
const ANALYSIS_DELAYS_MS: readonly number[] = [15_000, 30_000, 60_000];

const TITLE = 'SonarQube fixes by Nightshift';
const BODY = `Automated fixes for issues that SonarQube reported, and new tests for code that no test ran. There is one commit per fix or test, and its message says what it is for.

Every change passed this repository's own checks and a model's review before it was pushed. SonarQube judges the pull request as a whole.`;

export interface PublisherConfig {
  readonly github: GitHub;
  readonly sonar: SonarConfig;
  readonly remover: FixRemover;
  readonly knownSecrets?: readonly string[];
  readonly githubDelaysMs?: readonly number[];
  /** How long to wait for an analysis, and between two looks. The last delay repeats. */
  readonly analysisLimitMs?: number;
  readonly analysisDelaysMs?: readonly number[];
}

/** Which kind of issue makes a condition fail. Others, such as duplicated lines, name no issue. */
function typeBehind(metric: string): string | undefined {
  if (/security_rating|vulnerabilities/.test(metric)) return 'VULNERABILITY';
  if (/reliability_rating|bugs/.test(metric)) return 'BUG';
  if (/maintainability_rating|code_smells/.test(metric)) return 'CODE_SMELL';
  return /violations|issues/.test(metric) ? 'ANY' : undefined;
}

type Changes = Parameters<StateStore['updatePublication']>[1];
type IssueChanges = Map<string, { sonarqube?: string; rejectedBecause?: string }>;

export function createPublisher(workspace: Workspace, config: PublisherConfig): Publisher {
  const { github, sonar, remover } = config;
  const delays = config.analysisDelaysMs ?? ANALYSIS_DELAYS_MS;
  const limitMs = config.analysisLimitMs ?? ANALYSIS_LIMIT_MS;

  async function advance(store: StateStore, id: number, log: LogEvent): Promise<void> {
    const onGitHub = <T>(call: () => Promise<T>) => withRetries(config.githubDelaysMs ?? GITHUB_DELAYS_MS, log, call);
    const first = store.publication(id);
    const { repository, branch } = first;
    const target = workspace.target(first.target);
    // The settings can have changed since the run started, and a merge must fit both.
    if (target.repository !== repository) throw new Error(`targets.json no longer lists ${repository} for this target.`);
    const clone = workspace.repo(first.target);

    const { watchUntil } = store.state;
    const end = watchUntil === undefined ? Infinity : Date.parse(watchUntil);
    const isOver = () => Date.now() >= end;
    const OVER = 'The run was over before this was finished, so nothing was merged and the pull request stays open.';
    const save = (changes: Changes, issues?: IssueChanges) => store.updatePublication(id, changes, issues);
    const about = { publication: id, repository };
    const coveredBy = (keys: readonly string[]) =>
      store.state.issues.filter((issue) => issue.status === 'already_fixed' && issue.coveredBy && keys.includes(issue.coveredBy.issue)).map(({ key }) => key);
    const forAll = (keys: readonly string[], change: { sonarqube?: string; rejectedBecause?: string }): IssueChanges =>
      new Map([...keys, ...coveredBy(keys)].map((key) => [key, change]));
    const finish = (outcome: NonNullable<Publication['outcome']>, changes: Changes = {}, issues?: IssueChanges) => {
      save({ ...changes, step: 'finished', outcome }, issues);
      log('publish.finished', { ...about, outcome, ...(changes.reason === undefined ? {} : { reason: changes.reason }) });
    };

    /** Looks until `look` finds something or the step's time is over. Always looks once, also when a restart came late. */
    async function waitFor<T>(what: string, look: () => Promise<T | undefined>): Promise<{ found: T } | { problem: string }> {
      const deadline = Math.min(end, Date.parse(store.publication(id).since) + limitMs);
      for (let attempt = 0; ; attempt++) {
        let problem = `SonarQube has no result for ${what}`;
        try {
          const found = await look();
          if (found !== undefined) return { found };
        } catch (error) {
          problem = redactSecrets(error instanceof Error ? error.message : String(error), config.knownSecrets);
        }
        const left = deadline - Date.now();
        const sentence = problem.endsWith('.') ? problem.slice(0, -1) : problem;
        if (isOver()) return { problem: `${sentence} before the end of the run.` };
        if (left <= 0) return { problem: `${sentence} within the limit of ${Math.round(limitMs / 60_000)} minutes.` };
        const delayMs = Math.min(left, delays[Math.min(attempt, delays.length - 1)]!);
        log('publish.waiting', { ...about, problem, delayMs });
        await sleep(delayMs);
      }
    }

    /** SonarQube's verdict on exactly the pushed commit. */
    async function readVerdict(number: number, head: string): Promise<{ check: GateCheck; failed: FailedCondition[]; issues: Issue[] }> {
      let olderCommit = '';
      const answer = await waitFor(`commit ${head.slice(0, 10)}`, async () => {
        const analysis = await readPullRequestAnalysis(sonar, target.projectKey, number, log);
        if (!analysis) return undefined;
        if (analysis.commit !== head) {
          if (analysis.commit !== olderCommit) log('publish.other_commit_analysed', { ...about, expected: head, analysed: analysis.commit });
          olderCommit = analysis.commit;
          return undefined;
        }
        if (analysis.gate !== 'OK' && analysis.gate !== 'ERROR') return undefined;
        const issues = await fetchPullRequestIssues(sonar, target.projectKey, number, log);
        const failed = analysis.gate === 'ERROR' ? await readFailedConditions(sonar, target.projectKey, number, log) : [];
        // The answers above do not name a commit, so they only count when no other analysis came in between.
        const after = await readPullRequestAnalysis(sonar, target.projectKey, number, log);
        return after?.commit === head && after.date === analysis.date && after.gate === analysis.gate ? { gate: analysis.gate, issues, failed } : undefined;
      });
      if ('problem' in answer) {
        const detail = `${answer.problem}${olderCommit === '' ? '' : ` The newest result is for commit ${olderCommit.slice(0, 10)}.`}`;
        return { check: { commit: head, verdict: 'no result', detail, newIssues: [] }, failed: [], issues: [] };
      }
      const { gate, issues, failed } = answer.found;
      const newIssues = issues.map(({ rule, file, startLine, message }) => oneLine(`${rule} in ${file}${startLine === undefined ? '' : `:${startLine}`}: ${message}`, 300));
      if (gate === 'OK') return { check: { commit: head, verdict: 'passed', newIssues }, failed, issues };
      const detail = failed.map(({ text }) => text).join('; ') || 'SonarQube names no condition';
      return { check: { commit: head, verdict: 'failed', detail, newIssues }, failed, issues };
    }

    /** The fixes whose commits last changed the lines of the issues that fail the gate. */
    async function findCulprits({ head, issues: keys }: Publication, failed: readonly FailedCondition[], issues: readonly Issue[]): Promise<string[]> {
      const types = failed.map(({ metric }) => typeBehind(metric));
      const guilty = issues.filter(({ type, file, startLine }) => file !== '' && startLine !== undefined && (types.includes(type) || types.includes('ANY')));
      const commits = new Map((await listFixCommits(clone, workspace.prepared(target.projectKey).base, head)).map(({ commit, key }) => [commit, key]));
      const culprits = new Set<string>();
      for (const { file, startLine, endLine } of guilty) {
        for (const commit of await blameLines(clone, head, file, startLine!, endLine ?? startLine!)) {
          const key = commits.get(commit);
          if (key !== undefined && keys.includes(key)) culprits.add(key);
        }
      }
      return keys.filter((key) => culprits.has(key));
    }

    const recordMerge = (mergeCommit: string) => {
      save({ step: 'confirming', mergeCommit });
      log('publish.merged', { ...about, mergeCommit });
    };

    const steps: Record<Exclude<Publication['step'], 'finished'>, (publication: Publication) => Promise<void>> = {
      async pushing({ head }) {
        await onGitHub(() => github.checkRepository(repository, target.defaultBranch));
        await onGitHub(async () => {
          if ((await github.readBranch(repository, branch)) === head) return;
          await github.push(clone, repository, branch, head, target.defaultBranch);
          if ((await github.readBranch(repository, branch)) !== head) throw new GitHubError('GitHub does not show the pushed commit yet.', { temporary: true });
        });
        save({ step: 'opening' });
        log('publish.pushed', { ...about, branch, commit: head });
      },

      async opening({ head }) {
        // Asked again at every try: a request whose answer got lost can still have opened one.
        const pullRequest = await onGitHub(async (): Promise<PullRequest> => {
          const existing = await github.findPullRequest(repository, branch, target.defaultBranch, head);
          return existing ?? github.createPullRequest(repository, branch, target.defaultBranch, { title: TITLE, body: BODY });
        });
        const { number, url, open, mergeCommit } = pullRequest;
        if (!open) {
          finish('stopped', { pullRequest: { number, url }, reason: mergeCommit === undefined ? 'Someone closed the pull request.' : 'Someone else merged the pull request.' });
          return;
        }
        save({ step: 'checking', pullRequest: { number, url } });
        log('publish.opened', { ...about, number, url, commit: head });
      },

      async checking(publication) {
        const { head, issues, checks, pullRequest, takenOut } = publication;
        const { check, failed, issues: newIssues } = await readVerdict(pullRequest!.number, head);
        log('publish.checked', { ...about, number: pullRequest!.number, ...check });
        const saved = { checks: [...checks, check] };
        if (check.verdict === 'passed') {
          const passed = forAll(issues, { sonarqube: `${PASSED} in pull request ${pullRequest!.number}` });
          if (target.mergeWhenPassed === true) save({ ...saved, step: 'merging' }, passed);
          else finish('left for a person', { ...saved, reason: 'targets.json leaves merging this repository to a person.' }, passed);
          return;
        }
        const notPassed = forAll(issues, { sonarqube: `not passed by SonarQube: ${check.detail ?? 'no reason given'}` });
        if (check.verdict === 'no result') {
          if (isOver()) finish('out of time', { ...saved, reason: `${OVER} ${check.detail ?? ''}` }, notPassed);
          else finish('not passed', { ...saved, reason: check.detail ?? '' }, notPassed);
          return;
        }
        if (takenOut !== undefined) {
          finish('not passed', { ...saved, reason: `The quality gate failed again after fixes were taken out: ${check.detail}.` }, notPassed);
          return;
        }
        const isTest = (key: string) => store.issue(key).test !== undefined;
        const named = await findCulprits(publication, failed, newIssues);
        // Duplicated lines, for example, name no issue. The tests then go first, because they are new code.
        const suspects = named.length > 0 ? named : issues.filter(isTest);
        // Without its test, a fix that was only accepted thanks to one has nothing to rest on.
        const culprits = suspects.some(isTest) ? issues.filter((key) => suspects.includes(key) || store.issue(key).maxAttempts !== undefined) : suspects;
        if (culprits.length === 0) finish('not passed', { ...saved, reason: `The quality gate failed (${check.detail}), and no single fix could be named as the cause.` }, notPassed);
        else save({ ...saved, step: 'repairing', takenOut: culprits }, notPassed);
      },

      async repairing({ head, issues, checks, takenOut = [] }) {
        if (isOver()) {
          finish('out of time', { takenOut: [], reason: `${OVER} The quality gate had failed: ${checks.at(-1)?.detail ?? 'no reason given'}.` });
          return;
        }
        const result = await remover.takeOut(target.projectKey, head, takenOut, log);
        const why = checks.at(-1)?.detail ?? 'the quality gate failed';
        if (result.problem !== undefined) {
          finish('not passed', { takenOut: [], reason: `The quality gate failed (${why}). ${result.problem}` });
          return;
        }
        const rejected = forAll(takenOut, { rejectedBecause: `Taken out again, because SonarQube did not pass it: ${why}.` });
        const left = issues.filter((key) => !takenOut.includes(key));
        const changes = { head: result.head, issues: left };
        if (left.length === 0) finish('not passed', { ...changes, reason: `The quality gate failed (${why}), and every fix was taken out.` }, rejected);
        else save({ ...changes, step: 'pushing' }, rejected);
        log('publish.taken_out', { ...about, issues: [...rejected.keys()], commit: result.head });
      },

      async merging({ head, checks, pullRequest }) {
        const last = checks.at(-1);
        if (target.mergeWhenPassed !== true || last?.verdict !== 'passed' || last.commit !== head) throw new Error('Only a commit that SonarQube passed may be merged.');
        const { number } = pullRequest!;
        // Asked again at every try: a request whose answer got lost can still have merged it.
        const merged = await onGitHub(async () => {
          const now = await github.readPullRequest(repository, number);
          if (now.head !== head) return { reason: `The pull request is at commit ${now.head.slice(0, 10)}, which is not the one SonarQube passed.` };
          if (now.mergeCommit !== undefined) return { commit: now.mergeCommit };
          if (!now.open) return { reason: 'Someone closed the pull request.' };
          if (isOver()) return { reason: `${OVER} SonarQube had passed it.`, over: true };
          return { commit: await github.merge(repository, number, head) };
        });
        if (merged.commit === undefined) finish(merged.over ? 'out of time' : 'stopped', { reason: merged.reason });
        else recordMerge(merged.commit);
      },

      async confirming({ issues, mergeCommit, pullRequest }) {
        // SonarQube knows nothing of the crew's own test tasks.
        const all = [...issues, ...coveredBy(issues)].filter((key) => store.issue(key).test === undefined);
        const answer = await waitFor(`the merge commit ${mergeCommit!.slice(0, 10)}`, async () =>
          (await isAnalysed(sonar, target.projectKey, mergeCommit!, log)) ? readClosedIssues(sonar, target.projectKey, all, log) : undefined);
        if ('problem' in answer) {
          finish('merged', { reason: answer.problem });
          return;
        }
        const isClosed = (key: string) => answer.found.has(key);
        const texts = new Map(all.map((key) => [key, {
          sonarqube: `${PASSED} in pull request ${pullRequest!.number}, ${isClosed(key) ? 'and closed there after the merge' : 'but not reported as closed after the merge'}`,
        }]));
        finish('merged', { closed: all.filter(isClosed), notClosed: all.filter((key) => !isClosed(key)) }, texts);
      },
    };

    for (;;) {
      const publication = store.publication(id);
      if (publication.step === 'finished') return;
      await steps[publication.step](publication);
    }
  }

  /** One publication must not cost the run. What stopped it is saved and shown in the report. */
  async function attempt(store: StateStore, id: number, log: LogEvent): Promise<void> {
    try {
      await advance(store, id, log);
    } catch (error) {
      const { step } = store.publication(id);
      const problem = oneLine(redactSecrets(error instanceof Error ? error.message : String(error), config.knownSecrets), 500);
      const reason = step === 'merging' ? `${problem} Check the pull request: GitHub may have merged it all the same.` : problem;
      if (step !== 'finished') store.updatePublication(id, { step: 'finished', outcome: step === 'confirming' ? 'merged' : 'stopped', reason });
      log('publish.stopped', { publication: id, step, reason });
    }
  }

  /** The accepted fixes of a target that are not merged yet, and whether enough of them are new. */
  function dueIn(store: StateStore, target: string, final: boolean): readonly IssueRecord[] {
    const publications = (store.state.publications ?? []).filter((publication) => publication.target === target);
    const merged = new Set(publications.filter(({ outcome }) => outcome === 'merged').flatMap(({ issues }) => issues));
    const tried = new Set(publications.flatMap(({ issues }) => issues));
    const own = store.state.issues.filter((issue) => issue.target === target);
    const accepted = own.filter((issue) => issue.status === 'accepted' && !merged.has(issue.key));
    const fresh = accepted.filter(({ key }) => !tried.has(key));
    // Tests come one at a time, so an empty queue alone does not make them due.
    const due = fresh.length >= FIXES_PER_PULL_REQUEST || (own.every(isFinished) && (final ? fresh.length > 0 : fresh.some(({ test }) => !test)));
    return due ? accepted : [];
  }

  return {
    async publishDue(store, log, { final = false } = {}) {
      for (const { id, step } of store.state.publications ?? []) if (step !== 'finished') await attempt(store, id, log);
      for (const projectKey of new Set(store.state.issues.map((issue) => issue.target))) {
        const issues = dueIn(store, projectKey, final);
        if (issues.length === 0) continue;
        const { repository } = workspace.target(projectKey);
        if (repository === undefined) continue;
        const head = await resolveCommit(workspace.repo(projectKey), `refs/heads/${workspace.branch}`);
        const { id } = store.addPublication({ target: projectKey, repository, branch: workspace.branch, issues: issues.map(({ key }) => key), head });
        log('publish.started', { publication: id, target: projectKey, repository, commit: head, fixes: issues.length });
        await attempt(store, id, log);
      }
    },
  };
}
