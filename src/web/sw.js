// 離線用的背景程式（service worker）。建置時會把下面兩個底線包住的記號換成實際的值。
//
// - 頁面本身與程式、樣式：安裝時整批存起來，離線時從這裡拿。
// - 開啟頁面：先走網路（登入過期時才會被帶去登入頁），三秒內連不上就用存起來的那份。
// - 照片：內容不會變，看過一次就留在這台裝置上。
// - /api/：完全不碰，資料的離線與同步由頁面自己處理。
const VERSION = "__VERSION__";
const PRECACHE = __PRECACHE__;
const SHELL = `notes-shell-${VERSION}`;
const PHOTOS = "notes-photos";

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      await Promise.all(
        PRECACHE.map(async (url) => {
          // 被轉去登入頁就當作失敗，免得把登入頁存成首頁；下次開啟會再試
          const res = await fetch(url, { cache: "no-cache", redirect: "error" });
          if (!res.ok) throw new Error(`${url} ${res.status}`);
          await cache.put(url, res);
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("notes-shell-") && name !== SHELL) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

async function page(request) {
  const cache = await caches.open(SHELL);
  const saved = await cache.match("/");
  const network = fetch(request);
  if (!saved) return network;
  try {
    const res = await Promise.race([network, new Promise((resolve) => setTimeout(resolve, 3000))]);
    if (res) return res;
  } catch {
    // 離線
  }
  network.catch(() => {});
  return saved;
}

async function photo(request, path) {
  const cache = await caches.open(PHOTOS);
  const saved = await cache.match(path);
  if (saved) return saved;
  const res = await fetch(request);
  if (res.status === 200) await cache.put(path, res.clone());
  return res;
}

async function asset(request) {
  const cache = await caches.open(SHELL);
  return (await cache.match(request, { ignoreSearch: true })) ?? fetch(request);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (url.pathname.startsWith("/photos/")) event.respondWith(photo(request, url.pathname));
  else if (request.mode === "navigate") event.respondWith(page(request));
  else event.respondWith(asset(request));
});
