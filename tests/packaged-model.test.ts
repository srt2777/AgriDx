import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { readPackagedModel } from '../src/lib/packaged-model';
import { dieselModelPath } from '../src/components/parts-tractor/parts-catalog';

test('a studio download matches its exact bytes, format and model revision', async t => {
  const [path] = dieselModelPath.split('?');
  const bytes = await readFile(new URL('../public/' + path, import.meta.url));
  const controller = new AbortController();
  let content = () => new Response(bytes);
  t.mock.method(globalThis, 'fetch', async () => content());
  const data = await readPackagedModel(dieselModelPath, controller.signal);
  assert.ok(bytes.equals(new Uint8Array(data)));
  const stale = Buffer.from(bytes);
  stale[stale.length - 1] ^= 1;
  content = () => new Response(stale);
  await assert.rejects(readPackagedModel(dieselModelPath, controller.signal), /version mismatch/);
  for (const body of [bytes.subarray(0, -1), Buffer.from('<html>Unavailable</html>'), Buffer.alloc(0)]) {
    content = () => new Response(body);
    await assert.rejects(readPackagedModel(dieselModelPath, controller.signal), /Incomplete/);
  }
  content = () => new Response(null, { status: 404 });
  await assert.rejects(readPackagedModel(dieselModelPath, controller.signal), /unavailable/);
});

test('switching machine cancels the old transfer and a stalled transfer can be retried', async t => {
  const controller = new AbortController();
  const transfer = t.mock.method(globalThis, 'fetch', (_: string, { signal }: { signal: AbortSignal }) =>
    new Promise<Response>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }));
  const fetchModel = () => readPackagedModel(dieselModelPath, controller.signal, 50);
  const pending = fetchModel();
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(fetchModel(), { name: 'AbortError' });
  assert.equal(transfer.mock.callCount(), 1);
  const alive = new AbortController();
  await assert.rejects(readPackagedModel(dieselModelPath, alive.signal, 2), { name: 'AbortError' });
  assert.equal(alive.signal.aborted, false);
  assert.equal(transfer.mock.callCount(), 2);
});
