const CACHE_NAME = 'cnimun-racing-v4';
const STATIC_ASSETS = [
    './',
    './index.html',
    './styles.css',
    './controller.html',
    './controller.css',
    './controller.manifest.json',
    './404.html',
    './vendor/peerjs.min.js',
    './vendor/qrcode.min.js',
    './vendor/three/three.module.js',
    './vendor/three/GLTFLoader.js',
    './vendor/three/BufferGeometryUtils.js',
    './js/config.js',
    './js/tracks.js',
    './js/AssetManager.js',
    './js/Audio.js',
    './js/Track.js',
    './js/Car.js',
    './js/network.js',
    './js/input.js',
    './js/renderer.js',
    './js/hud.js',
    './js/main.js',
    './js/controller.js',
    './assets/icons/favicon.svg',
    './assets/icons/icon-192.png',
    './assets/icons/icon-512.png',
    './assets/models/cars/race.glb',
    './assets/models/cars/race-future.glb',
    './assets/models/cars/sedan-sports.glb',
    './assets/models/cars/hatchback-sports.glb',
    './assets/models/cars/cone.glb',
    './assets/models/cars/Textures/colormap.png',
    './assets/models/racing/decoration-forest.glb',
    './assets/models/racing/decoration-tents.glb',
    './assets/models/racing/Textures/colormap.png',
    './assets/models/city/grass-trees.glb',
    './assets/models/city/grass-trees-tall.glb',
    './assets/models/city/building-garage.glb',
    './assets/models/city/building-small-a.glb',
    './assets/models/city/Textures/colormap.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;

    // Network-first for HTML navigations so deployments update immediately; cache-first for models/JS/vendor
    if (req.mode === 'navigate' || url.pathname.endsWith('.html')) {
        event.respondWith(
            fetch(req).then((res) => {
                const copy = res.clone();
                caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
                return res;
            }).catch(() => caches.match(req))
        );
        return;
    }

    event.respondWith(
        caches.match(req).then((cached) => {
            if (cached) return cached;
            return fetch(req).then((res) => {
                if (res && res.status === 200) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
                }
                return res;
            });
        })
    );
});
