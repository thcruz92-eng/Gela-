/* Guarda o programa no aparelho para abrir sem internet depois da primeira vez. */
const NOME = 'gelae-__VERSAO__';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== NOME).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const externo = new URL(e.request.url).origin !== location.origin;
  e.respondWith((async () => {
    const cache = await caches.open(NOME);
    const guardado = await cache.match(e.request);
    if (externo && guardado) return guardado;            // Pyodide: não muda, usa o guardado
    try {
      const r = await fetch(e.request);
      if (r.ok || r.type === 'opaque') cache.put(e.request, r.clone());
      return r;
    } catch (erro) {
      if (guardado) return guardado;
      throw erro;
    }
  })());
});
