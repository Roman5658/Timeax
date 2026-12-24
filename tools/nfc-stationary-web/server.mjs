import {createHash,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';

export const CLOCK_PAGE='/nfc/stationary-clock';
export const CLOCK_CLAIM='/api/nfc/stationary-clock/claim';
export const CLOCK_MISSING_END='/api/nfc/stationary-clock/missing-end';
export const CLOCK_RECORD='/api/nfc/stationary-clock/record';
export const OFFLINE_PREPARE='/api/nfc/stationary-clock/offline/prepare',OFFLINE_SUBMIT='/api/nfc/stationary-clock/offline/submit',OFFLINE_STATUS='/api/nfc/stationary-clock/offline/status',OFFLINE_REVIEW='/api/nfc/stationary-clock/offline/review';
export const offlineCalendarPaths=[OFFLINE_PREPARE,OFFLINE_SUBMIT,OFFLINE_STATUS,OFFLINE_REVIEW,...['offline-client.mjs','offline-queue.mjs','offline-sw.js'].map(x=>CLOCK_PAGE+'/'+x)];
const paths=new Map([
 [CLOCK_PAGE, {file:'index.html',type:'text/html; charset=utf-8'}],
 [CLOCK_PAGE+'/panel.mjs',{file:'panel.mjs',type:'text/javascript; charset=utf-8'}],
 [CLOCK_PAGE+'/panel.css',{file:'panel.css',type:'text/css; charset=utf-8'}],
]);
const common={
 'Cache-Control':'no-store, private', 'Referrer-Policy':'no-referrer',
 'X-Content-Type-Options':'nosniff', 'X-Robots-Tag':'noindex, nofollow',
 'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x)&&!/^[0-]+$/.test(x);
const opaque=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const tagEntry=x=>typeof x==='string'&&/^[a-f0-9]{32}\.[a-f0-9]{32}\.[a-f0-9]{16}$/i.test(x);
const action=x=>x==='start'||x==='end';
const hash=x=>createHash('sha256').update(x).digest('hex');
const exact=(x,list)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===list.length&&list.every(k=>Object.hasOwn(x,k));
const issue=(code,error)=>json(code,{error});
const json=(code,value)=>Response.json(value,{status:code,headers:{...common,Vary:'Cookie'}});
const readAssets=async()=>new Map(await Promise.all([...paths].map(async([path,{file,type}])=>
 [path,{type,body:await readFile(new URL(file,import.meta.url))}])));

async function smallJson(request){
 if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')??'')||
    request.headers.has('content-encoding')||!request.body)throw Error('invalid');
 const size=request.headers.get('content-length');
 if(size!==null&&(!/^\d{1,4}$/.test(size)||Number(size)>512))throw Error('invalid');
 const reader=request.body.getReader();
 let timer,bytes=0;const chunks=[];
 try{
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),2500)});
  for(;;){
   const item=await Promise.race([reader.read(),timeout]);
   if(item.done)break;
   bytes+=item.value.length;
   if(bytes>512)throw Error('invalid');
   chunks.push(item.value);
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
 }finally{clearTimeout(timer);void reader.cancel().catch(()=>{});}
}

const validSession=(session,issuer,now)=>session?.issuer===issuer&&session.role==='worker'&&
 session.emailConfirmed===true&&session.isAnonymous===false&&id(session.subject)&&
 hex(session.sessionKey)&&Number.isSafeInteger(session.expiresAt)&&session.expiresAt>now&&
 typeof session.isActive==='function';

// The direct-calendar policy is a separately enabled, server-owned rollout.
// A valid SDM output identifies the enrolled card but does not prove presence.
export async function createStationaryWeb({origin,enabled=false,policy='site-presence',issuer,resolveSession,verifyTap,store,now=Date.now,offlineReviewHandler}){
 const base=new URL(origin);
 if(base.protocol!=='https:'||base.origin!==origin||typeof enabled!=='boolean'||!['site-presence','direct-calendar'].includes(policy)||typeof now!=='function')
  throw Error('A canonical HTTPS origin is required');
 if(enabled&&(typeof issuer!=='string'||!issuer||typeof resolveSession!=='function'||typeof verifyTap!=='function'||
   typeof store?.reserve!=='function'||typeof store?.record!=='function'||policy==='direct-calendar'&&store.policy!=='direct-calendar'))throw Error('Verified NFC dependencies required');
 const assets=await readAssets();
 const offline=enabled&&policy==='direct-calendar'&&typeof offlineReviewHandler==='function';
 if(offline){
  const page=assets.get(CLOCK_PAGE);page.body=Buffer.from(page.body.toString('utf8').replace('<html lang="pl">','<html lang="pl" data-offline-nfc="ready">').replace('<a id="login"','<button id="offline-start" type="button" hidden>Start</button><button id="offline-end" type="button" hidden>End</button><a id="login"'));
  for(const [name,file] of [['offline-client.mjs','client.mjs'],['offline-queue.mjs','queue.mjs'],['offline-sw.js','shell-sw.js']])assets.set(CLOCK_PAGE+'/'+name,{type:'text/javascript; charset=utf-8',body:await readFile(new URL('../nfc-offline/'+file,import.meta.url))});
 }
 return async function handle(request){
  const u=new URL(request.url);
  if(u.origin!==origin||u.search||u.hash)return issue(404,'unavailable');
  if(offline&&[OFFLINE_PREPARE,OFFLINE_SUBMIT,OFFLINE_STATUS,OFFLINE_REVIEW].includes(u.pathname))return offlineReviewHandler(request);
  const asset=assets.get(u.pathname);
  if(asset){
   if(request.method!=='GET'&&request.method!=='HEAD')return issue(405,'unavailable');
   return new Response(request.method==='GET'?asset.body:null,{headers:{...common,'Content-Type':asset.type,...(offline&&u.pathname===CLOCK_PAGE+'/offline-sw.js'?{'Service-Worker-Allowed':CLOCK_PAGE}:{})}});
  }
  const claim=u.pathname===CLOCK_CLAIM;
  if(!claim&&u.pathname!==CLOCK_RECORD)return issue(404,'unavailable');
  if(request.method!=='POST')return issue(405,'unavailable');
  const from=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
  if(from!==origin||(site!==null&&site!=='same-origin')||
      [...request.headers.keys()].some(k=>/^(authorization|forwarded|x-forwarded-.*|x-role|x-subject|x-issuer|x-tenant.*|x-timeax-.*)$/i.test(k)))
   return issue(403,'denied');
  if(!enabled)return issue(503,'not-enabled');
  if(request.signal.aborted)return issue(400,'invalid');
  let body;
  try{body=await smallJson(request)}catch{return issue(400,'invalid')}
  if(claim&&(!exact(body,['tagEntry'])||!tagEntry(body.tagEntry))||
     !claim&&(!exact(body,['offer','action'])||!opaque(body.offer)||!action(body.action)))
   return issue(400,'invalid');
  try{
   const session=await resolveSession(request);
   if(session?.state==='unavailable')return issue(503,'unavailable');
   const active=async()=>!request.signal.aborted&&validSession(session,issuer,now())&&
    await session.isActive()===true;
   if(!await active())return issue(401,'sign-in');
   const direct=policy==='direct-calendar';
   if(direct&&!hex(session.dbSessionDigest))return issue(401,'sign-in');
   const actor=Object.freeze({issuer,subject:session.subject,sessionKey:session.sessionKey,...(direct?{dbSessionDigest:session.dbSessionDigest}:{})});
   if(claim){
    const attested=await verifyTap({message:body.tagEntry,actor});
    const time=now();
    if(direct){
     if(!exact(attested,['kind','cardId','counter','tapDigest'])||attested.kind!=='sdm-registered-card'||
      !id(attested.cardId)||!hex(attested.tapDigest)||!Number.isInteger(attested.counter)||attested.counter<1||attested.counter>0xffffff)return issue(409,'retap');
    }else if(!exact(attested,['kind','cardId','tapDigest','presenceReceipt','presenceExpiresAt'])||
      attested.kind!=='sdm-and-site-presence'||!id(attested.cardId)||!hex(attested.tapDigest)||
      !hex(attested.presenceReceipt)||!Number.isSafeInteger(attested.presenceExpiresAt)||
      attested.presenceExpiresAt<=time||attested.presenceExpiresAt>time+20000)
     return issue(409,'retap');
    if(!await active())return issue(401,'sign-in');
    const offer=randomBytes(32).toString('base64url');
    // The durable adapter rechecks session, assignment and site opt-in,
    // consumes proof across workers, and reserves the current shift action.
    const reserved=await store.reserve({actor,...attested,offerDigest:hash(offer),ttlMs:10000});
    if(offline&&direct&&exact(reserved,['state'])&&reserved.state==='offline-review-required')return issue(409,'offline-review-required');
    if(!action(reserved?.action)||!Number.isSafeInteger(reserved.expiresAt)||
       reserved.expiresAt<=now()||reserved.expiresAt>time+10000||
       !direct&&reserved.expiresAt>attested.presenceExpiresAt)return issue(409,'retap');
    return json(200,{offer,action:reserved.action,expiresInMs:reserved.expiresAt-now()});
   }
   // record is atomic: consume session-bound offer, recheck all authorizations
   // and the expected shift revision, derive time from DB, and use the same
   // authoritative calendar/timecards as the normal worker cabin. On end,
   // insert one complete row in that store; no shadow completed tabulation.
   const result=await store.record({actor,offerDigest:hash(body.offer),action:body.action});
   if(direct&&body.action==='start'&&exact(result,['state'])&&result.state==='shift-already-recorded')
    return issue(409,'shift-already-recorded');
   if(body.action==='start'&&result?.state==='started'||body.action==='end'&&result?.state==='ended'&&id(result.canonicalShiftId)){
    const state=body.action==='start'?'started':'ended';let lease;
    if(offline)try{lease=offlineReviewHandler.renewForVerifiedSubject?.(actor.subject)}catch{}
    return json(200,lease?{state,offlineLease:lease}:{state});
   }
   return issue(409,'check-status');
  }catch{return issue(503,'check-status')}
 };
}
