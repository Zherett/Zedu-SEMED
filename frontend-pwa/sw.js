const CACHE_NAME = 'zedu-semed-v2.4.0';
const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icon.svg',
  './css/styles.css',
  './js/config.js',
  './js/icons.js',
  './js/utils.js',
  './js/api.js',
  './js/offline-db.js',
  './js/charts.js',
  './js/omr/templates.js',
  './js/omr/omr-engine.js',
  './js/omr/camera-ui.js',
  './js/sheet-generator.js',
  './js/views/login.js',
  './js/views/dashboard.js',
  './js/views/correcao.js',
  './js/views/validacao.js',
  './js/views/alunos.js',
  './js/views/cadastros.js',
  './js/views/auditoria.js',
  './js/views/sync.js',
  './js/app.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Nunca intercepta chamadas POST (API Google Apps Script) nem origens externas
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isCodeAsset = req.mode === 'navigate' ||
    /\.(html|js|css|webmanifest)$/i.test(url.pathname) ||
    url.pathname.endsWith('/');

  if (isCodeAsset) {
    // Network-First com fallback para Cache: garante atualizações imediatas quando online e 100% offline na zona rural
    event.respondWith(
      fetch(req)
        .then((networkRes) => {
          if (networkRes && networkRes.status === 200 && networkRes.type === 'basic') {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return networkRes;
        })
        .catch(() => caches.match(req))
    );
  } else {
    // Cache-First para ícones/assets binários estáticos
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req).then((networkRes) => {
        if (networkRes && networkRes.status === 200 && networkRes.type === 'basic') {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return networkRes;
      }))
    );
  }
});
