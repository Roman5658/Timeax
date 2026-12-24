import {createAbuseGate,publicRequestSource} from './public-abuse-gate.mjs';
export const PUBLIC_NIP_PATH='/api/timeax/public/nip';
export const PUBLIC_NIP_ROLE='timeax_public_nip_login',PUBLIC_NIP_RPC='timeax_api.public_worker_nip(text)',PUBLIC_NIP_SQL='SELECT timeax_api.public_worker_nip($1::text) AS result';
export function validPublicNip(nip){
 return typeof nip==='string'&&/^[0-9]{10}$/.test(nip)&&! /^(\d)\1{9}$/.test(nip)&&[6,5,7,2,3,4,5,6,7].reduce((sum,w,i)=>sum+w*Number(nip[i]),0)%11===Number(nip[9]);
}
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
const label=(v,max)=>typeof v==='string'&&v.trim().length>0&&[...v].length<=max&&!/[\p{Cc}\p{Cf}\p{Cs}]/u.test(v);
const resultKeys=['organizationId','worksiteId','name','address','kind','acceptsWorkerApplications'];
const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const response=(n,v,retryAfter=60)=>Response.json(v,{status:n,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...(n===429?{'Retry-After':String(retryAfter)}:{})}});

async function smallJson(r,max=96){
 if(!r.body||r.headers.has('content-encoding')||r.headers.get('content-type')!=='application/json')throw Error('invalid');
 const reader=r.body.getReader(),chunks=[];let total=0,timer;
 try{
  const time=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),1300)});
  for(;;){const x=await Promise.race([reader.read(),time]);if(x.done)break;if((total+=x.value.length)>max)throw Error('too large');chunks.push(x.value)}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
 }finally{clearTimeout(timer);void reader.cancel().catch(()=>{})}
}

// Keep the existing 12/min hard ceiling and ONE in-flight database lookup.
// A bounded, short queue gives a different proven source a chance to enter
// instead of allowing an active source to repeatedly win the only DB slot.
export function createPublicNipHandler({origin,lane,now=Date.now}){
 const admission=createAbuseGate({global:12,source:4,target:2,now});
 const bodyReaders=createAbuseGate({activeGlobal:16,activeSource:4,now});
 let active=false,activeSource=null;const waiting=[];
 function release(){
  active=false;activeSource=null;
  while(waiting.length){
   const next=waiting.shift();next.cleanup();
   if(next.request.signal.aborted){next.resolve(false);continue;}
   active=true;activeSource=next.source;next.resolve(true);return;
  }
 }
 function acquire(request,source){
  if(request.signal.aborted)return Promise.resolve(false);
  if(!active){active=true;activeSource=source;return Promise.resolve(true)}
  if(!source||source===activeSource||waiting.some(item=>item.source===source)||waiting.length>=3)return Promise.resolve(false);
  return new Promise(resolve=>{
   const entry={request,source,resolve,cleanup:()=>{clearTimeout(timer);request.signal.removeEventListener('abort',cancel)}};
   function cancel(){const index=waiting.indexOf(entry);if(index>=0){waiting.splice(index,1);entry.cleanup();resolve(false)}}
   const timer=setTimeout(cancel,2000);request.signal.addEventListener('abort',cancel,{once:true});waiting.push(entry);
  });
 }
 return async r=>{
  const u=new URL(r.url);
  if(u.origin!==origin||u.pathname!==PUBLIC_NIP_PATH||u.search||u.hash)return response(404,{error:'unavailable'});
  if(r.method==='GET')return response(200,{enabled:!!lane});
  if(!lane)return response(404,{error:'unavailable'});
  if(r.method!=='POST')return response(405,{error:'unavailable'});
  if(r.headers.get('origin')!==origin||(r.headers.has('sec-fetch-site')&&r.headers.get('sec-fetch-site')!=='same-origin'))return response(403,{error:'unavailable'});
  const source=publicRequestSource(r),reader=bodyReaders.enter({source});
  if(!reader.ok)return response(429,{error:'limit'},reader.retryAfter);
  let input;
  try{input=await smallJson(r)}catch{return response(400,{error:'invalid'})}finally{reader.release()}
  if(!exact(input,['nip'])||!validPublicNip(input.nip))return response(400,{error:'invalid'});
  if(!await acquire(r,source))return response(429,{error:'limit'},2);
  if(r.signal.aborted){release();return response(429,{error:'limit'},2)}
  const permit=admission.enter({source,target:source?source+':'+input.nip:null});
  if(!permit.ok){release();return response(429,{error:'limit'},permit.retryAfter)}
  try{
   const q=await lane.query(PUBLIC_NIP_SQL,[input.nip]),rows=q.rows;
   if(rows?.length!==1||!Array.isArray(rows[0].result)||rows[0].result.length>50)throw Error('bad result');
   const found=rows[0].result;
   if(found.some(x=>!exact(x,resultKeys)||!uuid(x.organizationId)||!uuid(x.worksiteId)||!label(x.name,120)||!label(x.address,310)||!['agency','factory'].includes(x.kind)||typeof x.acceptsWorkerApplications!=='boolean'))throw Error('bad projection');
   return response(200,{matches:found,limited:found.length===50});
  }catch{return response(503,{error:'unavailable'})}finally{permit.release();release()}
 };
}

export const NIP_MANAGE_PATH='/api/timeax/company/nip-visibility';
export const NIP_MANAGE_ROLE='timeax_nip_management_login',NIP_MANAGE_RPC='timeax_api.public_worker_nip_manage(text,text,text,jsonb)';
export const NIP_MANAGE_SQL='SELECT timeax_api.public_worker_nip_manage($1::text,$2::text,$3::text,$4::jsonb) AS result';
export function createPublicNipManagementHandler({origin,lane,resolveSession,now=Date.now}){
 const recent=new Map();let total=0;
 return async r=>{
  const u=new URL(r.url);
  if(u.origin!==origin||u.pathname!==NIP_MANAGE_PATH||u.search||u.hash||!lane)return response(404,{error:'not-enabled'});
  if(r.method!=='POST')return response(405,{error:'unavailable'});
  if(r.headers.get('origin')!==origin||(r.headers.has('sec-fetch-site')&&r.headers.get('sec-fetch-site')!=='same-origin'))return response(403,{error:'unavailable'});
  let s,body;
  try{s=await resolveSession(r);
   if(s?.state!=='verified'||s.emailConfirmed!==true||s.isAnonymous!==false||typeof s.isActive!=='function'||!await s.isActive())return response(401,{error:'login'});
  }catch{return response(503,{error:'unavailable'})}
  // This route needs more than the anonymous 96-byte envelope, but remains bounded.
  try{body=await smallJson(r,1600)}catch{return response(400,{error:'invalid'})}
  if(!exact(body,['action','input']))return response(400,{error:'invalid'});
  const {action,input}=body;
  const keys={get:['organizationId'],publish:['organizationId','worksiteId','address','confirmed'],unpublish:['organizationId','worksiteId'],'worker-search':['organizationId','enabled']}[action];
  if(!Array.isArray(keys)||!exact(input,keys)||!uuid(input.organizationId)||
   (keys.includes('worksiteId')&&!uuid(input.worksiteId))||(action==='publish'&&(!label(input.address,310)||input.confirmed!==true||input.address.includes('@')))||
   (action==='worker-search'&&typeof input.enabled!=='boolean'))return response(400,{error:'invalid'});
  const t=now();
  for(const [key,x] of recent)if(x.until<=t)recent.delete(key);
  if(total>=2||recent.size>=256&&!recent.has(s.subject))return response(429,{error:'limit'});
  const rate=recent.get(s.subject)??{n:0,until:t+60_000};
  if(rate.n>=30)return response(429,{error:'limit'});
  rate.n++;recent.set(s.subject,rate);total++;
  try{
   const q=await lane.query(NIP_MANAGE_SQL,[s.issuer,s.subject,action,input]);const v=q?.rows?.[0]?.result;
   if(!await s.isActive())return response(401,{error:'login'});
   if(q?.rows?.length!==1||!exact(v,['organizationId','publicEligible','workerSearchEnabled','sites'])||v.organizationId!==input.organizationId||
    typeof v.publicEligible!=='boolean'||typeof v.workerSearchEnabled!=='boolean'||!Array.isArray(v.sites)||v.sites.length>51||
    v.sites.some(x=>!exact(x,['id','name','published','businessAddress','fixedAddress'])||!uuid(x.id)||!label(x.name,180)||
     typeof x.businessAddress!=='string'||x.businessAddress!==''&&!label(x.businessAddress,310)||typeof x.published!=='boolean'||typeof x.fixedAddress!=='boolean'))
    return response(503,{error:'unavailable'});
   return response(200,v);
  }catch(e){return response(e?.code==='42501'?403:e?.code==='22023'?400:503,{error:'unavailable'})}finally{total--}
 };
}
