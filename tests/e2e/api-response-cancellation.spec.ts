import { test, expect } from '@playwright/test';
import { DashboardApiError, requestJson } from '../../frontend/src/lib/api';

// Model the response headers arriving before the body is cancelled. This is
// deliberately isolated from the real server, providers and private data.
test('response-body cancellation remains cancellation for reads and uncertain writes', async () => {
  const original = globalThis.fetch;
  try {
    for (const method of ['GET', 'POST']) {
      const owner = new AbortController();
      let bodyStarted!: () => void;
      const started = new Promise<void>(resolve => bodyStarted = resolve);
      let calls = 0;
      globalThis.fetch = async (_url, init) => {
        calls++;
        return new Response(new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"ok":'));
            init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason), { once: true });
            bodyStarted();
          },
        }), { status: 200 });
      };
      const read = requestJson('/synthetic', { method, signal: owner.signal });
      await started;
      owner.abort();
      await expect(read).rejects.toMatchObject({ name: 'AbortError' });
      expect(calls).toBe(1);
    }
  } finally { globalThis.fetch = original; }
});

test('response-body timeout is distinct from malformed JSON and HTTP rejection', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(new ReadableStream({
      start(controller) { controller.error(new DOMException('synthetic timeout', 'TimeoutError')); },
    }), { status: 200 });
    await expect(requestJson('/synthetic')).rejects.toMatchObject({
      name: 'DashboardApiError', message: 'Isteklo je vrijeme ucitavanja. Pokusaj ponovno.', status: undefined,
    });
    globalThis.fetch = async () => new Response('not json', { status: 200 });
    await expect(requestJson('/synthetic')).rejects.toMatchObject({
      name: 'DashboardApiError', message: 'Dashboard je vratio neispravan odgovor (200).', status: 200,
    });
    globalThis.fetch = async () => Response.json({ ok: false, error: 'synthetic quota' }, { status: 429 });
    const rejection = requestJson('/synthetic');
    await expect(rejection).rejects.toBeInstanceOf(DashboardApiError);
    await expect(rejection).rejects.toMatchObject({ status: 429, message: 'synthetic quota' });
  } finally { globalThis.fetch = original; }
});
