// Service worker mínimo: deixa o site instalável e abre o app mesmo com internet ruim.
// A tela é buscada sempre na rede primeiro (para pegar as atualizações) e só usa a cópia guardada se a rede falhar.
// As chamadas ao servidor (Apps Script) nunca são guardadas.
const CACHE = 'sam-simplificado-v1';
self.addEventListener('install', e => { self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(req).then(r => { const c = r.clone(); caches.open(CACHE).then(ch => ch.put(req, c)); return r; }).catch(() => caches.match(req).then(r => r || caches.match('./'))));
});
