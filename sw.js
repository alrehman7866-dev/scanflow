const V = 'scanflow-v2';
const FILES = ['./','index.html','app.js','extra.js','worker.js','manifest.json','icon-192.png','icon-512.png',
 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js',
 'https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.10.0-release.1/dist/opencv.js'];
self.oninstall = e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => skipWaiting()));
self.onactivate = e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== V).map(n => caches.delete(n)))));
self.onfetch = e => e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(n => { if (e.request.method === 'GET' && n.ok) { const copy = n.clone(); caches.open(V).then(c => c.put(e.request, copy)); } return n; })));
