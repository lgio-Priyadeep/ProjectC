import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = new URL('../dist/', import.meta.url);
const cacheFiles = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && entry.name !== 'sw.js')
  .map((entry) => relative(fileURLToPath(dist), join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
  .sort();

const hash = createHash('sha256');
for (const file of cacheFiles) {
  hash.update(file);
  hash.update(await readFile(new URL(file, dist)));
}

const worker = `const prefix = 'pantry-panic:' + self.registration.scope + ':';
const cacheName = prefix + ${JSON.stringify(hash.digest('hex').slice(0, 12))};
const urls = ${JSON.stringify(cacheFiles)}.map((file) => new URL(file, self.registration.scope).href);
const assets = new Set(urls);
const index = new URL('index.html', self.registration.scope).href;
const assetDirectory = new URL('assets/', self.registration.scope).href;

async function cachedUpgradeAsset(url) {
  // An online navigation can load a new shell before its waiting worker takes control.
  for (const key of await caches.keys()) {
    if (!key.startsWith(prefix) || key === cacheName) continue;
    const asset = await (await caches.open(key)).match(url, { ignoreVary: true });
    if (asset) return asset;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(urls.map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith(prefix) && key !== cacheName)
    .map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const appRoot = new URL(self.registration.scope);
  const appNavigation = request.mode === 'navigate' && url.origin === appRoot.origin &&
    (url.pathname === appRoot.pathname || url.pathname === new URL(index).pathname);
  const cached = (key) => caches.open(cacheName).then((cache) => cache.match(key, { ignoreVary: true }));
  if (appNavigation) {
    event.respondWith(fetch(request).then(async (response) => {
      if (response.status < 500) return response;
      return await cached(index) ?? response;
    }, async (error) => {
      const page = await cached(index);
      if (page) return page;
      throw error;
    }));
  } else if (assets.has(request.url)) {
    event.respondWith(cached(request.url).then((response) => response ?? fetch(request)));
  } else if (request.url.startsWith(assetDirectory)) {
    event.respondWith(cachedUpgradeAsset(request.url).then((response) => response ?? fetch(request)));
  }
});
`;

await writeFile(new URL('sw.js', dist), worker);
