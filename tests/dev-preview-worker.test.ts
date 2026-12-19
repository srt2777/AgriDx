import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { diagnosisChannel } from '../src/dev-preview/diagnosis-channel';
import type { PreviewDiagnosis } from '../src/dev-preview/diagnosis';
import type { ChatResponse } from '../shared/chat';

const question = (content: string): PreviewDiagnosis => ({
  request: { history: [{ role: 'user', content }] }, status: { enabled: false, provider: null, model: null },
});
const reply = (content: string) => ({ localSummary: content } as ChatResponse);

function fixture(options: { startupFailure?: boolean; interrupted?: boolean; hang?: boolean; idle?: number } = {}) {
  const events: string[] = [];
  const channel = diagnosisChannel(() => {
    events.push('open');
    const worker = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      onerror: null as (() => void) | null,
      terminate() { events.push('discard'); },
      postMessage(input: PreviewDiagnosis) {
        const content = input.request.history[0].content;
        events.push('send ' + content);
        if (options.hang) return;
        queueMicrotask(() => {
          if (options.interrupted) worker.onerror?.();
          else worker.onmessage?.({ data: { payload: reply(content) } });
        });
      },
    };
    queueMicrotask(() => {
      if (options.startupFailure) worker.onerror?.();
      else worker.onmessage?.({ data: { ready: true } });
    });
    return worker as unknown as Worker;
  }, async input => {
    events.push('fallback');
    return reply(input.request.history[0].content);
  }, options.idle, () => { events.push('released fallback'); });
  return { ...channel, events };
}

test('问答工作线程按需启动，串行复用，离开页面释放，再打开重新启动', async () => {
  const { run, release, events } = fixture();
  assert.deepEqual([...events], []);
  const responses = await Promise.all([run(question('A')), run(question('B'))]);
  assert.deepEqual(responses.map(item => item.localSummary), ['A', 'B']);
  release();
  await run(question('C'));
  release();
  assert.deepEqual(events, ['open', 'send A', 'send B', 'discard', 'open', 'send C', 'discard']);
});

test('问答结束后到达空闲上限释放工作线程，进行中的请求由原信号取消', async () => {
  const idle = fixture({ idle: 5 });
  await idle.run(question('A'));
  await wait(25);
  assert.deepEqual(idle.events, ['open', 'send A', 'discard']);
  const { run, events, release } = fixture({ hang: true, idle: 5 });
  const abort = new AbortController();
  const pending = run(question('B'), abort.signal);
  await wait(20);
  release();
  assert.deepEqual([...events], ['open', 'send B']);
  abort.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(run(question('C'), abort.signal), { name: 'AbortError' });
  assert.deepEqual(events, ['open', 'send B', 'discard']);
});

test('仅在工作线程启动失败且还未投递问题时回退，投递后异常不重复提问', async () => {
  const initial = fixture({ startupFailure: true });
  assert.equal((await initial.run(question('A'))).localSummary, 'A');
  assert.deepEqual(initial.events, ['open', 'discard', 'fallback']);
  initial.release();
  initial.release();
  assert.deepEqual(initial.events, ['open', 'discard', 'fallback', 'released fallback']);
  const later = fixture({ interrupted: true });
  await assert.rejects(later.run(question('B')), /interrupted/);
  assert.deepEqual(later.events, ['open', 'send B', 'discard']);
});

test('兼容模式在空闲和离开时释放当前选择，进行中的回答先完成', async () => {
  const idle = fixture({ startupFailure: true, idle: 5 });
  await idle.run(question('A'));
  await wait(25);
  await idle.run(question('B'));
  idle.release();
  assert.deepEqual(idle.events, ['open', 'discard', 'fallback', 'released fallback', 'fallback', 'released fallback']);
  const events: string[] = [];
  const channel = diagnosisChannel(() => { throw new Error('Worker unavailable'); }, async () => {
    channel.release();
    events.push('ready');
    return reply('complete');
  }, 1_000, () => { events.push('released'); });
  assert.equal((await channel.run(question('x'))).localSummary, 'complete');
  assert.deepEqual(events, ['ready', 'released']);
});
