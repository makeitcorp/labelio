// 아래 두 값은 빌드할 때 web/pwa.ts가 채운다
const VERSION = "__VERSION__";
const FILES = __FILES__;
const PREFIX = "labelio-";
const CACHE = PREFIX + VERSION;

self.addEventListener("install", (event) => {
  // 브라우저 캐시에 남은 옛 파일이 새 버전에 섞이지 않게 새로 받는다
  const requests = FILES.map((file) => new Request(file, { cache: "reload" }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(requests)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = (await caches.keys()).filter((name) => name.startsWith(PREFIX));
      // 바로 앞 버전은 남긴다. 아직 새로 고치지 않은 다른 탭이 그 파일을 쓴다
      const old = names.filter((name) => name !== CACHE).slice(0, -1);
      await Promise.all(old.map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "activate") void self.skipWaiting();
  if (event.data === "version") event.ports[0].postMessage(VERSION);
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const found =
        request.mode === "navigate"
          ? await cache.match("index.html")
          : ((await cache.match(request)) ?? (await caches.match(request)));
      return found ?? fetch(request);
    })(),
  );
});
