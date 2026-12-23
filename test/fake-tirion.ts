// Stands in for Tirion. Usage: fake-tirion.ts <control dir> <Tirion's own arguments>
// <control dir>/script.json maps an issue's message to what each launch for it does, in order.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { readLedger } from './fakes.ts';

export type Behaviour =
  | 'fix' | 'break' | 'nosonar' | 'secret' | 'outside' | 'nothing'
  | 'incomplete' | 'crash' | 'garbage' | 'hang' | 'lost' | 'refused' | 'limit' | 'denied'
  | { readonly from: string; readonly to: string }
  /** Files by path. `TEST` stands for the test file that Tirion was asked for. */
  | { readonly write: Readonly<Record<string, string>> };

export interface Launch {
  readonly message: string;
  readonly args: string[];
  readonly envNames: string[];
  readonly prompt: string;
}

/** Looks like a GitHub token. It is not one. */
export const FAKE_SECRET = `ghp_${'x1'.repeat(18)}`;

function finish(exitCode: number, classification: string, error?: string): never {
  writeFileSync(1, JSON.stringify({ schema_version: 1, exit_code: exitCode, exit_classification: classification, final_text: 'All fixed!', error }));
  process.exit(exitCode);
}

if (import.meta.main) {
  const [control = '', ...args] = process.argv.slice(2);
  if (args[0] === 'config') {
    console.log('config OK — no load warnings');
    process.exit(0);
  }
  const prompt = await text(process.stdin);
  const { file, code, message, testFile } = JSON.parse(prompt.slice(prompt.indexOf('\n{'))) as Record<'file' | 'code' | 'message' | 'testFile', string>;
  const ledger = join(control, 'launches.jsonl');
  const earlier = readLedger(ledger).map((line) => JSON.parse(line) as Launch).filter((launch) => launch.message === message).length;
  const launch: Launch = { message, args, envNames: Object.keys(process.env), prompt };
  appendFileSync(ledger, `${JSON.stringify(launch)}\n`);

  const script = JSON.parse(readFileSync(join(control, 'script.json'), 'utf8')) as Record<string, Behaviour[]>;
  const behaviour = script[message]?.[earlier] ?? 'fix';
  const path = join(args[args.indexOf('--cd') + 1]!, file);
  const replaceCode = (next: string) => writeFileSync(path, readFileSync(path, 'utf8').replace(code, next));

  if (existsSync(join(control, 'hang-fixer'))) {
    // Keeps writing, so a test can tell whether it is still alive.
    const program = `process.on('SIGTERM', () => {}); setInterval(() => require('fs').appendFileSync(${JSON.stringify(join(control, 'ticks'))}, '.'), 50)`;
    spawn(process.execPath, ['-e', program], { stdio: 'ignore' });
    writeFileSync(join(control, 'reached'), '');
    await new Promise(() => setInterval(() => {}, 1000));
  }
  if (typeof behaviour === 'object' && 'write' in behaviour) {
    for (const [name, content] of Object.entries(behaviour.write)) writeFileSync(join(args[args.indexOf('--cd') + 1]!, name === 'TEST' ? testFile : name), content);
    finish(0, 'success');
  }
  if (typeof behaviour === 'object') {
    const before = readFileSync(path, 'utf8');
    if (!before.includes(behaviour.from)) throw new Error('The text to replace is not in the file.');
    writeFileSync(path, before.replace(behaviour.from, () => behaviour.to));
    finish(0, 'success');
  }
  switch (behaviour) {
    case 'fix': replaceCode(code.replace('bad', 'good')); break;
    case 'break': replaceCode(code.replace('bad', 'broken')); break;
    case 'nosonar': replaceCode(`${code} // NOSONAR`); break;
    case 'secret': replaceCode(`${code} // ${FAKE_SECRET}`); break;
    case 'outside': writeFileSync(join(args[args.indexOf('--cd') + 1]!, 'README.md'), 'changed\n'); break;
    case 'nothing': break;
    case 'incomplete':
      replaceCode('half an edit');
      console.error('warning: the model did not produce a usable result');
      writeFileSync(1, JSON.stringify({ exit_code: 1, exit_classification: 'incomplete', outcome: { status: 'incomplete', reason: 'recovery_exhausted' } }));
      process.exit(1);
      break;
    case 'crash': finish(1, 'failure', 'internal error'); break;
    case 'garbage': console.log('not json'); process.exit(0); break;
    case 'lost': replaceCode('half an edit'); process.exit(75); break;
    case 'refused': finish(1, 'failure', 'provider request failed: tcp connect error: Connection refused (os error 61)'); break;
    case 'limit': finish(1, 'failure', 'usage limit reached, resets at 3am'); break;
    case 'denied': finish(1, 'permission_fail', 'non-interactive prompt requested permission'); break;
    case 'hang': await new Promise(() => setInterval(() => {}, 1000));
  }
  finish(0, 'success');
}
