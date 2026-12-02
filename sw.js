const CACHE = 'studio-parts-v3';
const ASSETS = ['./', 'index.html', 'css/style.css', 'js/main.js', 'js/model.js', 'js/export.js', 'js/gizmo.js', 'js/snap.js', 'js/viewcube.js',
  'vendor/three.module.js', 'vendor/three.core.js', 'vendor/three-mesh-bvh.module.js', 'vendor/three-bvh-csg.module.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(ch => ch.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
