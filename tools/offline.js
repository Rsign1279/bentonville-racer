const CACHE='square-racer-'+ "__RELEASE__";
const PRECACHE="__PRECACHE__";
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(PRECACHE)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(names=>Promise.all(names.filter(x=>x.startsWith('square-racer-')&&x!==CACHE).map(x=>caches.delete(x)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  const request=event.request,target=new URL(request.url);
  if(request.method!=='GET'||target.origin!==self.location.origin)return;
  if(request.mode==='navigate'){
    event.respondWith(fetch(request).catch(async()=>await caches.match('/')||Response.error()));
  }else if(PRECACHE.includes(target.pathname)){
    event.respondWith(caches.match(request,{ignoreSearch:true}).then(res=>res||fetch(request)));
  }
});
