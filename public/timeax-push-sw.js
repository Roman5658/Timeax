// Push only. Do not intercept requests or cache private workspace content.
const id='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const cabinet=new RegExp('^/workspace/'+id+'(?:/messages|/payslips#payslip-'+id+')?$');
const href=v=>typeof v==='string'&&cabinet.exec(v)?.[0]===v?v:'/';
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('push',event=>{
 let payload;try{payload=event.data?.json()}catch{}
 const path=href(payload?.path);
 const body=typeof payload?.body==='string'&&payload.body.length<=90?payload.body:'New notification in Timeax';
 event.waitUntil(self.registration.showNotification('Timeax',{
  body,icon:'/timeax-icon-mint-192.png',tag:'timeax-notification'+path,data:{path},
 }));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const path=href(event.notification.data?.path),target=new URL(path,self.location.origin).href;
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const exact=windows.find(client=>client.url===target);
  if(exact)return exact.focus();
  // Reuse an open window in this workspace for a receipt, without redirecting
  // another workspace or changing the behavior of generic notifications.
  if(path.includes('/payslips#')||path.startsWith('/workspace/')&&path.split('/').length===3){
   const workspace=path.split('/').slice(0,3).join('/');
   const same=windows.find(client=>{
    const url=new URL(client.url);
    return url.origin===self.location.origin&&(url.pathname===workspace||url.pathname.startsWith(workspace+'/'));
   });
   if(same?.navigate){
    try{const moved=await same.navigate(target);if(moved)return await moved.focus()}catch{}
   }
  }
  return self.clients.openWindow(target);
 })());
});
