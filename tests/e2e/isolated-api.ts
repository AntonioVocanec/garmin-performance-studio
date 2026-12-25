import {test as base, expect} from '@playwright/test';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {join} from 'node:path';

async function withStudio(use: (origin:string)=>Promise<void>) {
  const child = spawn('py', ['-3.14', '-I', '-B', '-u', join('tests','e2e','isolated-api.py')], {
    stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true,
  });
  const done = once(child, 'exit');
  const lines = createInterface({input: child.stdout});
  try {
    const first = await lines[Symbol.asyncIterator]().next();
    if (first.done || !/^http:\/\/127\.0\.0\.1:18\d{3}$/.test(first.value)) throw Error('Local test server unavailable');
    await use(first.value);
  } finally {
    lines.close();
    child.stdin.end();
    const [code] = await done;
    expect(code).toBe(0);
  }
}

// Scenarios with persistent profiles or catalogues start with a fresh storage directory.
export const isolatedTest = base.extend({
  baseURL: async ({}, use) => withStudio(use),
});

// Tests with explicit cleanup and an empty-archive assertion can share a worker.
export const workerTest = base.extend<{}, {isolatedOrigin: string}>({
  isolatedOrigin: [async ({}, use) => withStudio(use), {scope:'worker'}],
  baseURL: async ({isolatedOrigin}, use) => use(isolatedOrigin),
});
