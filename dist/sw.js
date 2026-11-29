'use strict';

const cachePrefix = 'cyberbox-shell-';
const shellCache = cachePrefix + 'v17';
const assets = [
  './index.html', './styles.css?v=15', './portal.css?v=16', './app.js?v=11', './chat.js?v=13', './install.js',
  './domain.js?v=18', './transport.js?v=9', './portal.js?v=18', './receipt-tools.js?v=9', './receipt.js?v=14', './complaints.js?v=1', './manifest.webmanifest?v=7',
  './assets/cyberbox-logo.png?v=7', './assets/cyberbox-icon.png?v=7',
  './assets/app-icon-192.png?v=7', './assets/app-icon-512.png?v=7', './assets/app-maskable-512.png?v=7',
  './assets/apple-touch-icon.png?v=7', './assets/barlow-condensed-800.woff2',
  './assets/space-grotesk.woff2', './assets/gaming-lounge-small.webp', './assets/gaming-with-friends.webp',
  './assets/gaming-with-friends-small.webp', './assets/snacks.webp', './assets/social.webp',
  './assets/robot-thoughtful.webp', './assets/robot-excited.webp', './assets/robot-happy.webp', './assets/robot-curious.webp',
  './assets/cyberbox-trailer-poster.webp'
];
const scope = self.registration.scope;
const assetUrls = new Set(assets.map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(shellCache);
    await cache.addAll(assets.map(path => new Request(new URL(path, scope), { cache: 'reload' })));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== shellCache).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;

  const url = new URL(request.url);
  if (request.mode === 'navigate' && (url.pathname === new URL(scope).pathname || url.pathname === new URL('index.html', scope).pathname)) {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(shellCache);
      return await cache.match(new URL('index.html', scope)) || Response.error();
    }));
    return;
  }

  if (assetUrls.has(request.url)) {
    event.respondWith((async () => {
      const cache = await caches.open(shellCache);
      return await cache.match(request) || fetch(request);
    })());
  }
});
