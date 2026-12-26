// Exercise the exact emitted API in a fresh JS runtime. Keep its search
// indexes, storage mocks and synthetic provider out of the catalog oracle.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const directory = process.argv[2];
const requests = JSON.parse(readFileSync(0, 'utf8'));
const { previewFetch } = await import(pathToFileURL(path.join(directory, 'api.mjs')).href);
const answers = [];
globalThis.fetch = async input => {
  const file = fileURLToPath(String(input));
  assert.equal(path.dirname(file), directory);
  assert.match(path.basename(file), /^knowledge-snapshot(?:-[^/]+)?\.bin$/);
  return new Response(readFileSync(file));
};
for (const body of requests) {
  const response = await previewFetch('/api/chat', { method: 'POST', body: JSON.stringify(body) });
  assert.equal(response.status, 200);
  answers.push(await response.json());
}
assert.equal((await previewFetch('/api/chat', { method: 'POST', body: '{' })).status, 400);
// PR2: preview chat degrades like the server route — a transient
// storage failure returns the answer with memorySaveFailed instead of
// throwing it away, while a deterministic conflict still returns 409.
{
  const values = new Map<string, string>();
  let failing = false;
  const fakeStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { if (failing) throw new Error('QuotaExceeded'); values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  (globalThis as unknown as Record<string, unknown>).localStorage = fakeStorage;
  try {
    const device = await (await previewFetch('/api/memory/devices', { method: 'POST', body: JSON.stringify({ name: '预览恢复车', machineType: '拖拉机', brand: '东方红', model: 'LF1504', hours: null, notes: '' }) })).json();
    const session = await (await previewFetch('/api/memory/sessions', { method: 'POST', body: JSON.stringify({ deviceId: device.id }) })).json();
    assert.equal(session.revision, 0);
    const chatBody = (revision: number, content: string) => JSON.stringify({ sessionId: session.id, revision, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }] });
    const saved = await (await previewFetch('/api/chat', { method: 'POST', body: chatBody(0, '东方红 LF1504 水温过高怎么办') })).json();
    assert.equal(saved.memorySaveFailed, undefined);
    assert.equal(saved.memory.revision, 1);
    failing = true;
    const failed = await (await previewFetch('/api/chat', { method: 'POST', body: chatBody(1, '冷却液泄漏检查正常') })).json();
    assert.equal(failed.memorySaveFailed, true);
    assert.equal(failed.memory, undefined);
    assert.ok(String(failed.choices[0].message.content).trim().length > 0, 'the generated preview answer must survive the storage failure');
    const restored = await (await previewFetch(`/api/memory/sessions/${session.id}`)).json();
    assert.equal(restored.revision, 1, 'no turn was persisted, so the revision is unchanged');
    assert.equal(restored.messages.length, 2);
    failing = false;
    const conflict = await previewFetch('/api/chat', { method: 'POST', body: chatBody(0, '用旧版本再问一次') });
    assert.equal(conflict.status, 409);
    const conflictBody = await conflict.json();
    assert.equal(conflictBody.code, 'memory_conflict');
    assert.equal(conflictBody.memorySaveFailed, undefined);
  } finally {
    delete (globalThis as unknown as Record<string, unknown>).localStorage;
  }
}
assert.equal((await previewFetch('/api/chat', { method: 'POST', body: '{}' })).status, 400);
assert.equal((await previewFetch('/api/chat', { method: 'GET' })).status, 404);
assert.equal((await previewFetch('/api/unknown')).status, 404);
const controller = new AbortController();
controller.abort();
await assert.rejects(previewFetch('/api/health', { signal: controller.signal }), { name: 'AbortError' });
const health = await (await previewFetch('/api/health')).json();
assert.equal(health.knowledge.learningEntries, 6875);
assert.equal(health.llm.configured, false);
// Simulate the browser and a deployed same-origin gateway, without a real key.
const originalFetch = globalThis.fetch;
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
let aiCalls = 0, unavailable = false;
Object.defineProperty(globalThis, 'window', { value: {}, configurable: true });
globalThis.fetch = async (input: any) => {
  if (String(input) === '/api/dev-ai/status') return Response.json({ enabled: true, provider: 'deepseek', model: 'synthetic-model' });
  assert.equal(String(input), '/api/dev-ai/chat'); aiCalls++;
  return unavailable ? Response.json({ error: 'quota' }, { status: 429 }) : Response.json({ provider: 'deepseek', model: 'synthetic-model', content: '拖拉机冷却系统通过冷却液循环和散热器向空气散热。需要结合具体型号资料核对结构。' });
};
try {
  const enabledHealth = await (await previewFetch('/api/health')).json();
  assert.equal(enabledHealth.llm.configured, true); assert.equal(enabledHealth.coordination.allowExternalAi, true); assert.equal(enabledHealth.coordination.defaultMode, 'auto');
  const request = { messages: [{ role: 'user', content: '拖拉机冷却系统的基本原理是什么？' }], diagnosisMode: 'ai_assisted' };
  const remote = await (await previewFetch('/api/chat', { method: 'POST', body: JSON.stringify(request) })).json();
  assert.equal(aiCalls, 1); assert.equal(remote.provider, 'deepseek'); assert.ok(remote.diagnosticReply.aiSupplement); assert.equal(remote.diagnosisTrace.aiAttempts, 1);
  const local = await (await previewFetch('/api/chat', { method: 'POST', body: JSON.stringify({ ...request, diagnosisMode: 'knowledge_only' }) })).json();
  assert.equal(local.provider, 'knowledge-base'); assert.equal(aiCalls, 1); assert.equal(local.diagnosisTrace.aiAttempts, 0);
  unavailable = true;
  const fallback = await (await previewFetch('/api/chat', { method: 'POST', body: JSON.stringify(request) })).json();
  assert.equal(aiCalls, 2); assert.equal(fallback.provider, 'knowledge-base'); assert.equal(fallback.fallbackReason, 'provider_unavailable');
} finally {
  globalThis.fetch = originalFetch;
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
}
writeFileSync(path.join(directory, 'chat-results.json'), JSON.stringify({ answers, health }));
