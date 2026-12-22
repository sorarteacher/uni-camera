// 오프라인용: 한 번 연 파일은 폰에 보관해 두고 씀. 새 버전을 올리면 VERSION을 바꿀 것
const VERSION = 'uni-web-1';
const CORE = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-180.png',
  'js/app.js', 'js/util.js', 'js/store.js', 'js/dates.js', 'js/cuts.js', 'js/media.js', 'js/render.js', 'js/player.js',
  'js/export.js', 'js/viewer.js', 'js/picker.js', 'js/project.js', 'js/editor.js', 'js/camera.js', 'js/faces.js',
  'js/facegroups.js', 'js/collage.js', 'js/faceapi.js', 'js/blur.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.headers.has('range')) return;   // 음악·동영상 부분 요청은 그대로
  // 앱 파일: 인터넷 되면 새것, 안 되면 보관한 것 / 모델·음악: 보관한 것 먼저
  const heavy = /\/(models|music|vendor)\//.test(req.url);
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    if (heavy) {
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok && res.status === 200) cache.put(req, res.clone());
      return res;
    }
    try {
      const res = await fetch(req);
      if (res.ok && res.status === 200) cache.put(req, res.clone());
      return res;
    } catch {
      return (await cache.match(req)) || (await cache.match('index.html'));
    }
  })());
});
