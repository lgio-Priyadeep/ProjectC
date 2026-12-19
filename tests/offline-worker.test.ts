import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

test('offline worker serves the installed shell and assets precached by a waiting update', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'pantry-worker-test-'));
  try {
    mkdirSync(join(directory, 'scripts'));
    mkdirSync(join(directory, 'dist'));
    copyFileSync(new URL('../scripts/build-offline.mjs', import.meta.url), join(directory, 'scripts', 'build-offline.mjs'));
    writeFileSync(join(directory, 'dist', 'index.html'), '<title>Pantry Panic</title>');
    execFileSync(process.execPath, [join(directory, 'scripts', 'build-offline.mjs')]);
    const script = readFileSync(join(directory, 'dist', 'sw.js'), 'utf8');
    const base = 'https://example.test/game/';
    const waitingCache = `pantry-panic:${base}:waiting`;
    const otherScope = 'pantry-panic:https://example.test/other/:waiting';
    const waitingModule = base + 'assets/index-next.js';
    const otherModule = base + 'assets/index-other.js';
    const handlers = new Map();
    let network: () => Promise<Response>;
    let installed = true;
    runInNewContext(script, {
      self: { registration: { scope: base }, addEventListener: (type, handler) => handlers.set(type, handler) },
      URL,
      fetch: () => network(),
      caches: {
        keys: async () => [otherScope, waitingCache],
        open: async (key) => ({
          match: async (url) => {
            if (key === otherScope) return url === otherModule ? new Response('other scope') : undefined;
            if (key === waitingCache) return url === waitingModule ? new Response('waiting module') : undefined;
            return installed && url === base + 'index.html' ? new Response('installed shell') : undefined;
          },
        }),
      },
    });
    async function request(url = base, mode = 'navigate') {
      let answer: Promise<Response> | undefined;
      handlers.get('fetch')({
        request: { method: 'GET', mode, url },
        respondWith: (promise) => { answer = promise; },
      });
      return answer;
    }

    network = async () => new Response('new build');
    assert.equal(await (await request())?.text(), 'new build');
    network = async () => { throw new TypeError('offline'); };
    assert.equal(await (await request())?.text(), 'installed shell');
    assert.equal(await (await request(waitingModule, 'cors'))?.text(), 'waiting module');
    await assert.rejects(request(otherModule, 'cors'), /offline/);
    network = async () => new Response('origin unavailable', { status: 503 });
    assert.equal(await (await request(base + 'index.html'))?.text(), 'installed shell');
    assert.equal(await request(base + 'other'), undefined);
    installed = false;
    assert.equal((await request())?.status, 503);
    installed = true;
    network = async () => new Response('gone', { status: 404 });
    assert.equal((await request())?.status, 404);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
