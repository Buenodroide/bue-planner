// Service worker do Bue Planner: guarda a tela do app para abrir sem internet.
// Os dados ficam guardados pelo próprio app, no aparelho, e na planilha do Drive de cada pessoa.
// Ao mudar qualquer arquivo da tela, aumente a versão abaixo (bp-v2, bp-v3...).
const VERSAO = 'bp-v1';
const CASCA = ['./', 'index.html', 'app.css', 'app.js', 'dados.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(CASCA)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  // apaga só caches antigos do Bue Planner (o Bue Calendar usa o mesmo endereço base)
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('bp-') && k !== VERSAO).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const daRede = fetch(e.request).then(r => {
    if (r.ok) { const copia = r.clone(); caches.open(VERSAO).then(c => c.put(e.request, copia)); }
    return r;
  });
  const limite = new Promise((_, nao) => setTimeout(() => nao(new Error('lento')), 4000));
  e.respondWith(Promise.race([daRede, limite])
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || daRede.catch(() => caches.match('index.html')))));
});
