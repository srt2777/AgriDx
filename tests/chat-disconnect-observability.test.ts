import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import http from 'node:http';
import { afterEach, beforeEach, test } from 'node:test';
import type { DiagnosticResult } from '../server/diagnosis/service';
import { createChatRoutes } from '../server/routes/chat';

// No sessionId is sent, so the memory store is never touched; the stub
// below only guards against accidental use in this test.
const unusedStore = () => { throw new Error('memory store must not be used in this test'); };
const body = JSON.stringify({ machineType: '拖拉机', brand: '东方红', model: 'LF904S', messages: [{ role: 'user', content: '指示灯间歇闪烁怎么办' }] });

async function startServer(diagnose: (input: unknown) => Promise<unknown>) {
  const app = express();
  app.use(express.json());
  // Handshake on entry into the real route. On a busy runner a fixed
  // client timer could expire before Express had even read the request.
  const entered = Promise.withResolvers<void>();
  const settled = Promise.withResolvers<boolean>();
  let first = true;
  app.use('/api', createChatRoutes(async (input, _memory, signal) => {
    if (!first) return diagnose(input) as Promise<DiagnosticResult>;
    first = false;
    assert.ok(signal);
    const disconnected = once(signal, 'abort', { signal: AbortSignal.timeout(5000) });
    entered.resolve();
    try {
      await disconnected;
      return await diagnose(input) as DiagnosticResult;
    } finally {
      // Allow the route to handle the result before inspecting its log.
      setImmediate(() => settled.resolve(signal.aborted));
    }
  }, unusedStore as never));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.on('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  const disconnect = async () => {
    await assert.rejects(post(port, entered.promise), /client interrupted/);
    assert.ok(await settled.promise, 'server must observe the aborted request');
  };
  return { server, port, disconnect };
}
async function stopServer(server: http.Server) {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
function post(port: number, entered?: Promise<void>): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const request = http.request({ hostname: '127.0.0.1', port, path: '/api/chat', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, response => {
      let output = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { output += chunk; });
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body: output }));
    });
    request.on('error', reject);
    if (entered) request.setTimeout(10000, () => request.destroy(new Error('diagnosis did not start')));
    request.end(body);
    if (entered) void entered.then(() => request.destroy(new Error('client interrupted')));
  });
}

let warnings: string[];
let originalWarn: typeof console.warn;
beforeEach(() => {
  warnings = [];
  originalWarn = console.warn;
  console.warn = (...args: unknown[]) => { warnings.push(args.map(String).join(' ')); };
});
afterEach(() => { console.warn = originalWarn; });

test('chat route logs a skip and does not throw when the client disconnects before the answer', async () => {
  const { server, port, disconnect } = await startServer(async () => {
    return { choices: [{ message: { role: 'assistant', content: 'synthetic answer' } }], model: 'fixture-model', provider: 'fixture' };
  });
  try {
    // The client goes away while the answer is still being computed; the
    // server must notice the dead connection instead of writing to it.
    await disconnect();
    assert.ok(warnings.some(message => message.includes('[chat] response skipped: client disconnected')),
      `expected a disconnect skip log, got: ${JSON.stringify(warnings)}`);
    // The server is still healthy afterwards: a normal request completes.
    const response = await post(port);
    assert.equal(response.status, 200);
    assert.match(response.body, /synthetic answer/);
  } finally { await stopServer(server); }
});

test('chat route does not throw when the diagnosis fails after the client disconnects', async () => {
  const { server, port, disconnect } = await startServer(async () => {
    throw new Error('synthetic upstream failure');
  });
  try {
    await disconnect();
    // The follow-up request proves the error path did not crash the route:
    // with the client still connected it reaches the normal 502 handling.
    const response = await post(port);
    assert.equal(response.status, 502);
  } finally { await stopServer(server); }
});
