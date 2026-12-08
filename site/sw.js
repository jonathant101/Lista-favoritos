// Guarda a página e os arquivos estáticos no navegador (abre na hora) e confere atualizações em segundo plano.
// Nunca guarda /api/*: favoritos e notas sempre vêm do servidor.
const C = "fav-v1";
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(C).then((c) => c.addAll(["/", "/index.html"])).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== C).map((x) => caches.delete(x)))).then(() => self.clients.claim()));
});
const notify = () => self.clients.matchAll().then((l) => l.forEach((c) => c.postMessage("upd")));
self.addEventListener("fetch", (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  e.respondWith((async () => {
    const c = await caches.open(C), hit = await c.match(r);
    const net = fetch(r).then(async (res) => {
      if (res.ok) {
        const a = hit && hit.headers.get("etag"), b = res.headers.get("etag");
        if (a && b && a !== b && (r.mode === "navigate" || u.pathname === "/index.html")) notify();
        await c.put(r, res.clone());
      }
      return res;
    }).catch(() => hit);
    e.waitUntil(net);
    return hit || net;
  })());
});
