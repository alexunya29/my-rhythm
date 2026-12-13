const VERSION = '2026-12-13.3';
const ENV = new URL(self.location.href).searchParams.get('environment');
if (!['develop', 'production'].includes(ENV)) throw new Error('Invalid deployment environment');
const PREFIX = `my-rhythm:${self.registration.scope}:${ENV}:`;
const CACHE = `${PREFIX}${VERSION}`;
const ASSETS = [
  './privacy.html', './terms.html', './legal.css', './legal.js', './legal-links.js',
  './', './index.html', './manifest.json', './app.js?v=20261213', './storage.js?v=20261213', './pwa.js?v=20261213', './google-drive.js?v=20261213',
  './styles.css?v=20261206', './puppertino.css?v=20261206',
  './assets/vendor/puppertino.css', './assets/vendor/fontawesome.css',
  './assets/logo/symbol.png', './assets/logo/favicon.svg', './assets/logo/apple-touch-icon.png',
  './assets/logo/pwa-192.png', './assets/logo/pwa-512.png',
  ...['fa-brands-400', 'fa-regular-400', 'fa-solid-900', 'fa-v4compatibility'].flatMap(font => ['woff2', 'ttf'].map(ext => `./assets/webfonts/${font}.${ext}`))
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS.map(path => new Request(new URL(path, self.registration.scope), { cache: 'reload' })))));
});
self.addEventListener('message', event => {
  if (event.data?.type === 'ACTIVATE_UPDATE') event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => {
  // Only release caches are removed. IndexedDB and localStorage are untouched.
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    if (event.request.mode === 'navigate') {
      const legal = ['privacy.html', 'terms.html'].find(name => url.pathname === new URL(name, self.registration.scope).pathname);
      return (await cache.match(new URL(legal || './index.html', self.registration.scope))) || fetch(event.request);
    }
    return (await cache.match(event.request)) || fetch(event.request);
  }));
});
