// ネットが切れても遊べるように、読み込んだファイルをしまっておく。
// このサイトのファイルは、いつもネットの新しいほうを先に使い、つながらないときだけ、しまったものを使う。
// three.js は版が決まっていて中身が変わらないので、しまったものを先に使う。
const CACHE = "station-diorama-3d-v1";
const CDN = "https://cdn.jsdelivr.net/npm/three@";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith("station-diorama-3d-") && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));

const mine = (url) => url.startsWith(self.registration.scope);

async function fresh(request) {
  const res = await fetch(request);
  if (res.ok) await (await caches.open(CACHE)).put(request, res.clone());
  return res;
}

// はじめて開いたときに、もう読み終わっているファイルも しまう。
self.addEventListener("message", (e) => {
  if (!Array.isArray(e.data?.urls)) return;
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const url of e.data.urls) {
      if (typeof url !== "string" || !(mine(url) || url.startsWith(CDN)) || (await cache.match(url))) continue;
      await cache.add(url).catch(() => {});
    }
  })());
});

self.addEventListener("fetch", (e) => {
  const { request } = e, { url } = request;
  if (request.method !== "GET" || !(mine(url) || url.startsWith(CDN))) return;
  e.respondWith((async () => {
    const saved = () => caches.match(request, { ignoreSearch: request.mode === "navigate" });
    if (url.startsWith(CDN)) return (await saved()) ?? fresh(request);
    try { return await fresh(request); } catch (error) {
      const old = await saved();
      if (old) return old;
      throw error;
    }
  })());
});
