// Local stand-ins for SonarQube Cloud and Ollama. Tests never leave this machine.
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import type { TestContext } from 'node:test';

async function serve(t: TestContext, handle: (request: IncomingMessage, response: ServerResponse) => Promise<void>): Promise<string> {
  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      response.statusCode = 599;
      response.end(String(error));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** A server that answers with JSON, or with 404 where `answer` returns undefined. */
export function startApi(t: TestContext, answer: (path: string, params: URLSearchParams) => unknown): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/require-await
  return serve(t, async (request, response) => {
    const { pathname, searchParams } = new URL(request.url!, 'http://localhost');
    const value = answer(pathname, searchParams);
    response.statusCode = value === undefined ? 404 : 200;
    response.end(JSON.stringify(value ?? {}));
  });
}

export const PROJECT = 'acme_shop';

/** An issue as `api/issues/search` returns it. */
export function rawIssue(key: string, fields: Record<string, unknown> = {}) {
  return {
    key,
    rule: 'typescript:S9011',
    severity: 'MAJOR',
    component: `${PROJECT}:web/src/App.tsx`,
    project: PROJECT,
    line: 45,
    hash: '78647f454d93b59294c34ca1f3ed714a',
    textRange: { startLine: 45, endLine: 47, startOffset: 8, endOffset: 81 },
    flows: [],
    status: 'OPEN',
    message: 'Add an explicit "type" attribute to this button.',
    effort: '2min',
    debt: '2min',
    tags: [],
    creationDate: '2026-11-15T17:32:23+0000',
    updateDate: '2026-12-22T17:52:29+0000',
    type: 'BUG',
    organization: 'acme',
    issueStatus: 'OPEN',
    ...fields,
  };
}

export interface SonarRequest {
  readonly path: string;
  readonly params: Record<string, string>;
  readonly authorization: string | undefined;
}

export interface SonarOptions {
  readonly issues?: readonly object[];
  /** Issues per project key. Any other project is then unknown and gets a 404. */
  readonly projects?: Readonly<Record<string, readonly object[]>>;
  /** Answers given, in order, before the normal ones: a status, or `drop` to cut the connection. */
  readonly failures?: (number | 'drop')[];
  readonly errorBody?: string;
}

export async function startSonar(t: TestContext, { issues: allIssues = [], projects, failures = [], errorBody = '' }: SonarOptions) {
  const requests: SonarRequest[] = [];
  // eslint-disable-next-line @typescript-eslint/require-await
  const url = await serve(t, async (request, response) => {
    const { pathname, searchParams } = new URL(request.url!, 'http://localhost');
    requests.push({ path: pathname, params: Object.fromEntries(searchParams), authorization: request.headers.authorization });
    const failure = failures.shift();
    if (failure === 'drop') {
      request.socket.destroy();
      return;
    }
    if (failure !== undefined) {
      response.statusCode = failure;
      response.end(errorBody);
      return;
    }
    response.setHeader('content-type', 'application/json');
    const project = searchParams.get('component') ?? searchParams.get('componentKeys') ?? '';
    const issues = projects ? (projects[project] ?? []) : allIssues;
    if (projects && !(project in projects)) {
      response.statusCode = 404;
      response.end('{}');
    } else if (pathname === '/api/components/show') {
      response.end(JSON.stringify({ component: { key: searchParams.get('component'), qualifier: 'TRK' }, ancestors: [] }));
    } else if (pathname === '/api/issues/search') {
      const p = Number(searchParams.get('p'));
      const ps = Number(searchParams.get('ps'));
      const page = issues.slice((p - 1) * ps, p * ps);
      const paging = { pageIndex: p, pageSize: ps, total: issues.length };
      response.end(JSON.stringify({ total: issues.length, p, ps, paging, issues: page, components: [], facets: [] }));
    } else {
      response.statusCode = 404;
      response.end();
    }
  });
  return { url, requests };
}

export interface ModelInput {
  readonly issues: { key: string; message: string }[];
  readonly problemsWithPreviousAnswer?: string[];
}

interface ChatBody {
  readonly model: string;
  readonly stream?: boolean;
  readonly format?: unknown;
  readonly messages: { role: string; content: string }[];
}

/** An Ollama server whose model answers with `answer(input, call)`; call numbers start at 1. */
export async function startModel(t: TestContext, answer: (input: ModelInput, call: number) => unknown) {
  const calls: { body: ChatBody; input: ModelInput }[] = [];
  const url = await serve(t, async (request, response) => {
    if (request.url !== '/api/chat') {
      response.statusCode = 404;
      response.end('{}');
      return;
    }
    const body = JSON.parse(await text(request)) as ChatBody;
    const input = JSON.parse(body.messages.findLast((message) => message.role === 'user')!.content) as ModelInput;
    calls.push({ body, input });
    const value = answer(input, calls.length);
    response.setHeader('content-type', 'application/x-ndjson');
    response.end(
      `${JSON.stringify({
        model: body.model,
        created_at: new Date().toISOString(),
        message: { role: 'assistant', content: typeof value === 'string' ? value : JSON.stringify(value) },
        done: true,
        done_reason: 'stop',
        prompt_eval_count: 10,
        eval_count: 10,
      })}\n`,
    );
  });
  return { url, calls };
}

export const queueAll = ({ issues }: ModelInput) => ({
  decisions: issues.map(({ key }) => ({ key, action: 'queue', reason: '' })),
});
