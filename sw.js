// La app se sirve de la red si hay conexión y de la copia guardada si no la hay.
const P='biblioteca-portadas';
const C='biblioteca-v2';
const F=['./','index.html','styles.css','app.js','manifest.webmanifest','vendor/zxing-reader.js','vendor/zxing_reader.wasm','icons/icon-192.png'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(F)))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('biblioteca-')&&x!==C&&x!==P).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET')return;
  // Las portadas se guardan para verlas sin conexión
  if(e.request.destination==='image'&&u.origin!==location.origin&&/(^|\.)(media-amazon\.com|openlibrary\.org|archive\.org|google\.com|googleusercontent\.com)$/.test(u.hostname)){
    e.respondWith(caches.open(P).then(c=>c.match(e.request).then(r=>r||fetch(e.request).then(n=>{if(n.ok||n.type==='opaque'){const k=n.clone();e.waitUntil(c.put(e.request,k).catch(()=>{}))}return n}))));return;
  }
  if(u.origin!==location.origin)return;
  e.respondWith(fetch(e.request).then(r=>{if(r.ok){const k=r.clone();e.waitUntil(caches.open(C).then(c=>c.put(e.request,k)))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||Response.error())));
});
