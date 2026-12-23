const VERSION = '202612240102-5798e84c';
const FILES = ["./","./chart-4.4.1.js","./manifest.json","./licenses.txt","./icon-192.png","./icon-512.png","./icon-maskable-512.png","./apple-touch-icon.png"];
const PREFIX = 'field-note-';
const CACHE = PREFIX + VERSION;
const PAGE = './';
const WAIT_MS = 3000;

const versionOf = html => (html.match(/<meta name="app-version" content="([^"]+)"/) || [])[1] || '';

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map(async url => {
      const res = await fetch(url, { cache: 'reload' });
      if (!res.ok || res.redirected) throw new Error(`${url} ${res.status}`);
      // 배포 직후에는 서버가 옛 페이지를 줄 수 있습니다. 판이 다르면 이번 설치를 그만두고 다음에 다시 합니다.
      if (url === PAGE && versionOf(await res.clone().text()) !== VERSION) throw new Error('page is not ' + VERSION);
      await cache.put(url, res);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
    for (const client of await self.clients.matchAll({ type: 'window' })) client.postMessage({ type: 'app-version', version: VERSION });
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const rest = url.pathname.slice(scope.pathname.length);
  if (req.mode === 'navigate') {
    if (rest === '' || rest === 'index.html') event.respondWith(openPage(event));
    return;
  }
  if (FILES.includes('./' + rest)) event.respondWith(openFile(rest, req));
});

async function openFile(rest, req) {
  const cache = await caches.open(CACHE);
  return (await cache.match('./' + rest)) || fetch(req);
}

async function openPage(event) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(PAGE);
  const fresh = fetchPage(cache, saved && versionOf(await saved.clone().text()));
  event.waitUntil(fresh.catch(() => {}));
  if (!saved) return fresh;
  const late = new Promise(resolve => setTimeout(resolve, WAIT_MS, null));
  return (await Promise.race([fresh.catch(() => null), late])) || saved;
}

async function fetchPage(cache, savedVersion) {
  const res = await fetch(PAGE, { cache: 'no-cache' });
  if (!res.ok || res.redirected) throw new Error('page ' + res.status);
  const html = await res.clone().text();
  const version = versionOf(html);
  // 공용 와이파이의 로그인 화면이나, 저장본보다 오래된 페이지는 쓰지 않습니다.
  if (!version) throw new Error('not our page');
  if (savedVersion && version < savedVersion) throw new Error('older page');
  // 새 페이지가 쓰는 파일이 다 모였을 때만 새 페이지를 씁니다.
  for (const [, file] of html.matchAll(/<script src="(\.\/[^"]+)"/g)) {
    if (await cache.match(file)) continue;
    const part = await fetch(file, { cache: 'no-cache' });
    if (!part.ok) throw new Error(`${file} ${part.status}`);
    await cache.put(file, part);
  }
  await cache.put(PAGE, res.clone());
  return res;
}
