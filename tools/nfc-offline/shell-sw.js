// Detached candidate, do not register until server offline review is ready.
// This scope does not intercept APIs, worker cabinets, or push notifications.
const PAGE='/nfc/stationary-clock', ASSETS=[PAGE,PAGE+'/panel.mjs',PAGE+'/panel.css',PAGE+'/offline-queue.mjs',PAGE+'/offline-client.mjs'];
const CACHE='timeax-nfc-shell-v3';
self.addEventListener('install',event=>event.waitUntil((async()=>{
 // Cache only explicit, public, static, credential-free resources; an HTML
 // login/error page must not be cached in place of a script or the NFC shell.
 const cache=await caches.open(CACHE);
 const types=['text/html','text/javascript','text/css','text/javascript','text/javascript'];
 for(const [i,path] of ASSETS.entries()){
  const response=await fetch(path,{credentials:'omit',cache:'no-store',redirect:'error'});
  if(!response.ok||response.headers.get('content-type')?.split(';')[0]!==types[i])throw Error('nfc-shell-unavailable');
  await cache.put(path,response);
 }
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const request=event.request,u=new URL(request.url);
 if(request.method!=='GET'||u.origin!==self.location.origin||u.search||!ASSETS.includes(u.pathname))return;
 event.respondWith((async()=>{
  try{const response=await fetch(request,{signal:AbortSignal.timeout(2500)});if(response.status<500)return response;}catch{}
  return await (await caches.open(CACHE)).match(u.pathname)??Response.error();
 })());
});
