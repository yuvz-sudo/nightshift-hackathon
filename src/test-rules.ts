// What code can say about a new test: what its diff may hold, and how its failure is to be read.
import { SUPPRESSIONS, changedLines } from './evidence.ts';
import type { ChangedFile } from './git.ts';
import { looksLikeSecret } from './secrets.ts';
import type { TestProof } from './state.ts';

export const MAX_TEST_LINES = 200;
/** How many broken versions of the code a test is run against. */
export const MAX_BROKEN_VERSIONS = 5;

/** Results must be the same tomorrow and on another computer. The checks have no network either way. */
const UNSTABLE: readonly (readonly [name: string, pattern: RegExp])[] = [
  ['the real clock', /\bDate\.now\b|\bnew Date\(\s*\)|\bperformance\.now\b|\bhrtime\b|\btime\.(?:time|monotonic|perf_counter|sleep)\b|\b(?:datetime|date)\.(?:now|today|utcnow)\b|\bsetTimeout\b|\bsetInterval\b/],
  ['random values', /\bMath\.random\b|\brandomUUID\b|\brandomBytes\b|\bgetRandomValues\b|\b(?:import|from) (?:random|secrets|uuid)\b|\burandom\b/],
  ['the network', /\bfetch\(|["'](?:node:)?(?:https?|net|tls|dgram|dns)["']|\bXMLHttpRequest\b|\b(?:import|from) (?:requests|httpx|socket|urllib|aiohttp)\b/],
  ['other programs or environment variables', /\bchild_process\b|\b(?:import|from) subprocess\b|\bos\.system\b|\bprocess\.env\b|\bos\.(?:environ|getenv)\b/],
];

/** Why the diff cannot be accepted as a new test at `path`, or undefined. */
export function findTestViolation(files: readonly ChangedFile[], patch: string, path: string, knownSecrets: readonly string[] = []): string | undefined {
  const other = files.find((file) => file.path !== path);
  if (other) return `A test task may only add ${path}, but it changes ${other.path}.`;
  const [file] = files;
  if (!file) return 'Nothing was changed.';
  if (file.status !== 'A' || file.binary || file.specialMode) return `A test task may only add ${path} as a new text file.`;
  if (file.added > MAX_TEST_LINES) return `The test has ${file.added} lines; the limit is ${MAX_TEST_LINES}.`;
  const { added } = changedLines(patch);
  for (const [name, pattern] of SUPPRESSIONS) if (added.some((line) => line.search(pattern) !== -1)) return `It adds ${name}.`;
  for (const [name, pattern] of UNSTABLE) if (added.some((line) => pattern.test(line))) return `The test uses ${name}.`;
  if (looksLikeSecret(added.join('\n'), knownSecrets)) return 'It adds something that looks like a secret.';
  return undefined;
}

/** Whether an expectation was not met. Otherwise the test itself is broken, for example by a wrong import. */
export function isFailedAssertion(output: string): boolean {
  return output.split('\n').some((raw) => {
    const line = raw.trim();
    return line.includes('AssertionError') || line.startsWith('E       assert ') || (line.startsWith('Expected ') && (line.includes(' to ') || line.includes(' not ')));
  });
}

/** Also written into the commit, so that a restart finds the numbers again. */
export const describeProof = ({ linesNewlyRun, changesTried, changesCaught }: TestProof) =>
  `lines newly run: ${linesNewlyRun}; broken versions caught: ${changesCaught} of ${changesTried}`;

export function parseProof(evidence: string | undefined): TestProof | undefined {
  const match = /^lines newly run: (\d+); broken versions caught: (\d+) of (\d+)$/.exec(evidence ?? '');
  return match ? { linesNewlyRun: Number(match[1]), changesCaught: Number(match[2]), changesTried: Number(match[3]) } : undefined;
}

export const noticesEnough = ({ changesTried, changesCaught }: Pick<TestProof, 'changesTried' | 'changesCaught'>) =>
  changesCaught >= 1 && changesCaught * 2 >= changesTried;
