// Service worker : garde l'app disponible hors ligne.
// Changer VERSION à chaque mise à jour des fichiers pour forcer le rafraîchissement.
const VERSION = 'todo-v7';
const APP_FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' : on prend les fichiers frais sur internet, pas une vieille copie du navigateur.
  event.waitUntil(caches.open(VERSION).then((cache) =>
    cache.addAll(APP_FILES.map((u) => new Request(u, { cache: 'reload' })))
  ));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Police Google : cache d'abord, réseau sinon (puis on garde une copie).
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(req, copy));
        return res;
      }).catch(() => new Response('', { status: 503 })))
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Fichiers de l'app : réseau d'abord (pour recevoir les mises à jour), cache si hors ligne.
  // cache: 'no-cache' : le navigateur vérifie toujours auprès du site s'il y a du nouveau
  // (sinon il peut garder une vieille copie jusqu'à 10 minutes).
  event.respondWith(
    fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(req, copy));
      }
      return res;
    }).catch(() =>
      caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html'))
    )
  );
});
