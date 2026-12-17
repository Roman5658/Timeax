import {BREAK_MODES,BREAK_PROTOCOL} from './break-scope.mjs';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {verifyNtag424SampleProfile} from './sdm-verifier.mjs';

const profile='ntag424-aes-sdm-uid-cnt-empty-mac-v1';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)&&!/^[0-]+$/.test(v);
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v)&&!/^0+$/.test(v);
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const scan=v=>typeof v==='string'&&/^[a-f0-9]{32}[.][a-f0-9]{32}[.][a-f0-9]{16}$/i.test(v);
const digest=v=>createHash('sha256').update('timeax:stationary-setup:v1:'+v).digest('hex');
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const reply=(status,data)=>Response.json(data,{status,headers:{
 'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',Vary:'Cookie'}});
const match=/^\/api\/agency-profile\/([a-f0-9-]{36})\/worksite\/([a-f0-9-]{36})\/stationary-card$/;
const factoryMatch=/^\/api\/factory-profile\/([a-f0-9-]{36})\/worksite\/([a-f0-9-]{36})\/stationary-card$/;
export const matchesStationaryAgencyPath=path=>match.test(path);
export const matchesStationaryFactoryPath=path=>factoryMatch.test(path);

async function smallBody(request){
 if(request.headers.get('content-type')?.split(';')[0]!=='application/json'||
    request.headers.has('content-encoding')||Number(request.headers.get('content-length'))>768||!request.body)throw Error();
 const reader=request.body.getReader(),chunks=[];
 let length=0,timer;
 try{
  const time=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error()),2000);});
  for(;;){
   const item=await Promise.race([reader.read(),time]);
   if(item.done)break;
   length+=item.value.length;
   if(length>768)throw Error();
   chunks.push(item.value);
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
 } finally{
  clearTimeout(timer);
  void reader.cancel().catch(()=>{});
 }
}

const overdueMs=x=>Number.isSafeInteger(x)&&x>=1000000000000&&x<=9999999999999;
const recoveryReason=x=>typeof x==='string'&&x.length>=3&&x.length<=120&&x===x.trim()&&Buffer.byteLength(x,'utf8')<=240&&!/[\p{Cc}\p{Cf}]/u.test(x);
const validMinutes=x=>Number.isSafeInteger(x)&&x>=0&&x<=60;
const validPlanWindow=x=>exact(x,['enabled','earlyMinutes','lateMinutes'])&&typeof x.enabled==='boolean'&&
 validMinutes(x.earlyMinutes)&&validMinutes(x.lateMinutes);
const breakRevision=v=>Number.isSafeInteger(v)&&v>=0;
const breakConfig=v=>exact(v,['mode','revision'])&&BREAK_MODES.includes(v.mode)&&breakRevision(v.revision);
const journalEvents=new Set(['verified-tap','start','break-start','break-end','end']);
const journalCursor=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{24,180}$/.test(v);
const civilDay=v=>typeof v==='string'&&/^20\d\d-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
function settings(value,scope,breaks=false){
 if(!value||value.organizationId!==scope.organizationId||value.worksiteId!==scope.worksiteId||
   ![null,'manual','leader','nfc_terminal','nfc_stationary'].includes(value.mode)||
   !Array.isArray(value.cards)||value.cards.length>50||
   value.cards.some(c=>!uuid(c?.id)||typeof c.verifiedAt!=='string'||!Number.isFinite(Date.parse(c.verifiedAt))))return null;
 return {organizationId:scope.organizationId,worksiteId:scope.worksiteId,mode:value.mode,
  ...(validPlanWindow(value.planWindow)?{planWindow:{enabled:value.planWindow.enabled,
    earlyMinutes:value.planWindow.earlyMinutes,lateMinutes:value.planWindow.lateMinutes}}:{}),
  cards:value.cards.map(c=>({id:c.id,verifiedAt:c.verifiedAt,...(breaks&&c.journalReady===true?{journalReady:true}:{}),...(breaks&&breakConfig(c.breakConfig)?{breakConfig:{mode:c.breakConfig.mode,revision:c.breakConfig.revision}}:{})}))};
}

// Site authority, expiry, replay and record activation are decided in the
// persistent store, which independently validates the actual cookie digest.
// The browser never supplies its claimed role/scope or marks its own proof valid.
export function createStationaryAgencyHandler({origin,issuer,resolveManagedSession,store,vault,now=Date.now,recovery=null,factoryOwn=false}){
 if(origin!=='https://timeax.pl'||typeof issuer!=='string'||!issuer||typeof resolveManagedSession!=='function'||
   ['settings','begin','readPending','verifyCounter'].some(k=>typeof store?.[k]!=='function')||
   typeof vault?.seal!=='function'||typeof vault?.open!=='function')throw Error('Stationary provisioning is not configured');
 const breaks=store.breaksProtocol===BREAK_PROTOCOL;
 return async request=>{
  const u=new URL(request.url),m=(factoryOwn?factoryMatch:match).exec(u.pathname);
  if(!m||u.origin!==origin||u.search||u.hash||!uuid(m[1])||!uuid(m[2]))return reply(404,{error:'unavailable'});
  const method=request.method,site=request.headers.get('sec-fetch-site'),from=request.headers.get('origin');
  if(site!==null&&site!=='same-origin'||method==='POST'&&from!==origin||from!==null&&from!==origin)
   return reply(403,{error:'denied'});
  if(!['GET','POST'].includes(method))return reply(405,{error:'method'});
  const scope={organizationId:m[1],worksiteId:m[2],...(factoryOwn?{factoryOwn:true}:{})};
  try{
   const s=await resolveManagedSession(request);
   if(s?.state!=='verified'||s.issuer!==issuer||s.emailConfirmed!==true||s.isAnonymous!==false||
      !uuid(s.subject)||!hex(s.pushSessionKey,64)||s.expiresAt<=now())return reply(401,{error:'sign-in'});
   const actor={issuer,subject:s.subject,sessionDigest:s.pushSessionKey};
   if(method==='GET'){
    const result=settings(await store.settings(actor,scope,'status',{}),scope,breaks);
    if(!result)return reply(403,{error:'denied'});
    const recoveryHint=factoryOwn?null:recovery?.offer(s,scope);
    return reply(200,recoveryHint&&result.cards.some(c=>c.id===recoveryHint.cardId)?{...result,recovery:recoveryHint}:result);
   }
   let p;
   try{p=await smallBody(request);}catch{return reply(400,{error:'invalid'});}
   if(breaks&&p?.action==='save-break-mode'&&exact(p,['action','cardId','mode','revision'])&&uuid(p.cardId)&&
      BREAK_MODES.includes(p.mode)&&breakRevision(p.revision)){
    const result=await store.settings(actor,scope,'save-break-mode',{cardId:p.cardId,mode:p.mode,revision:p.revision});
    if(result?.error==='changed')return reply(409,{error:'changed'});
    const clean=settings(result,scope,true),applied=clean?.cards.find(c=>c.id===p.cardId)?.breakConfig;
    return applied?.mode===p.mode&&applied.revision>p.revision?reply(200,clean):reply(403,{error:'denied'});
   }
   if(breaks&&p?.action==='read-break-journal'&&(exact(p,['action','cardId','day'])||exact(p,['action','cardId','day','cursor'])&&journalCursor(p.cursor))&&uuid(p.cardId)&&civilDay(p.day)){
    const v=await store.settings(actor,scope,'read-break-journal',{cardId:p.cardId,day:p.day,...(p.cursor?{cursor:p.cursor}:{})});
    const zone=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'});
    if(v?.organizationId!==scope.organizationId||v?.worksiteId!==scope.worksiteId||v?.cardId!==p.cardId||v?.day!==p.day||
     !Array.isArray(v.items)||v.items.length>200||typeof v.more!=='boolean'||(v.next!==undefined&&(!journalCursor(v.next)||v.more!==true||v.next===p.cursor))||v.items.some(r=>!uuid(r?.membershipId)||typeof r.name!=='string'||
     !r.name.trim()||r.name.length>160||!overdueMs(r.at)||zone.format(new Date(r.at))!==p.day||!journalEvents.has(r.event)))
     return reply(403,{error:'denied'});
    return reply(200,{cardId:p.cardId,day:p.day,more:v.more,...(v.next?{next:v.next}:{}),items:v.items.map(({membershipId,name,at,event})=>({membershipId,name,at,event}))});
   }
   if(factoryOwn&&p?.action==='list-overdue'&&exact(p,['action'])){
    const result=await store.settings(actor,scope,'status',{readAbandoned:true});
    if(result?.state!=='overdue'||!Array.isArray(result.items)||result.items.length>30||
       result.items.some(x=>!uuid(x?.id)||!uuid(x?.memberId)||!overdueMs(x.startMs)))return reply(403,{error:'denied'});
    return reply(200,{items:result.items.map(x=>({id:x.id,memberId:x.memberId,startMs:x.startMs}))});
   }
   if(factoryOwn&&p?.action==='clear-overdue'&&exact(p,['action','id','startMs','reason','confirmed'])&&
      p.confirmed===true&&uuid(p.id)&&overdueMs(p.startMs)&&recoveryReason(p.reason)){
    const result=await store.settings(actor,scope,'status',{clearAbandoned:{id:p.id,startMs:p.startMs,reason:p.reason}});
    if(result?.error==='changed')return reply(409,{error:'changed'});
    return result?.state==='cleared'&&result.id===p.id?reply(200,{state:'cleared',id:p.id}):reply(403,{error:'denied'});
   }
   if(!factoryOwn&&p?.action==='recover-own-card'&&exact(p,['action','cardId','tagEntry'])&&uuid(p.cardId)&&scan(p.tagEntry)){
    const result=await recovery?.redeem(s,actor,scope,p,request.signal);
    return result?.keys?reply(200,result.keys):reply(result?.freshRequired?428:409,{error:result?.freshRequired?'fresh-email-required':'recovery-unavailable'});
   }
   if(p?.action==='resume'&&exact(p,['action'])&&typeof store.resume==='function'){
    const setup=randomBytes(32).toString('base64url');
    const card=await store.resume(actor,scope,digest(setup));
    if(!card||card.organizationId!==scope.organizationId||card.worksiteId!==scope.worksiteId||
      !hex(card.binding,32)||typeof card.expiresAt!=='string'||Date.parse(card.expiresAt)<=now())
     return reply(409,{error:'setup-unavailable'});
    if(typeof card.firstRead!=='boolean')return reply(409,{error:'setup-unavailable'});
    return reply(200,{setup,expiresAt:card.expiresAt,firstRead:card.firstRead,
     cardUrl:origin+'/nfc/stationary-clock#tap='+card.binding+'.'+'0'.repeat(32)+'.'+'0'.repeat(16)});
   }
   if(!factoryOwn&&p?.action==='save-plan-window'&&exact(p,['action','planWindow'])&&validPlanWindow(p.planWindow)){
    const result=settings(await store.settings(actor,scope,'status',{savePlanWindow:p.planWindow}),scope,breaks);
    return result?.planWindow?reply(200,result):reply(403,{error:'denied'});
   }
   if(p?.action==='prepare'&&exact(p,['action','uid'])&&hex(p.uid,14)){
    const cardId=randomUUID(),binding=randomBytes(16).toString('hex'),setup=randomBytes(32).toString('base64url');
    const card={...scope,cardId,binding,profile,uid:Buffer.from(p.uid,'hex'),metaKey:randomBytes(16),readKey:randomBytes(16)};
    try{
     const ready=await store.begin(actor,scope,{cardId,binding,sealed:vault.seal(card),tokenDigest:digest(setup)});
     if(ready?.cardId!==cardId||typeof ready.expiresAt!=='string'||Date.parse(ready.expiresAt)<=now())return reply(409,{error:'setup-unavailable'});
     // The agency operator receives these two card-specific verifier keys once for
     // local setup, never the card's master key or the server vault key. Treat an
     // authorized operator as trusted for their own site, not as location attestation.
     return reply(201,{setup,expiresAt:ready.expiresAt,
      cardUrl:origin+'/nfc/stationary-clock#tap='+binding+'.'+'0'.repeat(32)+'.'+'0'.repeat(16),
      metaKey:card.metaKey.toString('hex'),readKey:card.readKey.toString('hex')});
    }finally{card.uid.fill(0);card.metaKey.fill(0);card.readKey.fill(0);}
   }
   if(p?.action==='verify'&&exact(p,['action','setup','tagEntry'])&&token(p.setup)&&scan(p.tagEntry)){
    const tokenDigest=digest(p.setup),card=await store.readPending(actor,scope,tokenDigest);
    const [binding,encrypted,mac]=p.tagEntry.toLowerCase().split('.');
    if(!card||card.organizationId!==scope.organizationId||card.worksiteId!==scope.worksiteId||card.binding!==binding)
     return reply(409,{error:'setup-unavailable'});
    const keys=vault.open(card);
    if(!keys)return reply(409,{error:'setup-unavailable'});
    let hit;
    try{hit=verifyNtag424SampleProfile({encrypted,mac,metaKey:keys.metaKey,readKey:keys.readKey,expectedUid:keys.uid});}
    finally{keys.uid.fill(0);keys.metaKey.fill(0);keys.readKey.fill(0);}
    if(!hit||hit.counter<=0)return reply(409,{error:'retap'});
    const result=await store.verifyCounter(actor,scope,tokenDigest,hit.counter);
    if(result?.state==='first-read')return reply(200,{state:'first-read'});
    if(result?.state==='verified'&&result.cardId===card.cardId)return reply(200,{state:'verified',id:card.cardId});
    return reply(409,{error:'retap'});
   }
   if(p?.action==='activate'&&exact(p,['action','cardId'])&&uuid(p.cardId)||
      p?.action==='disable'&&exact(p,['action','cardId','fallback'])&&uuid(p.cardId)&&[null,'manual','leader'].includes(p.fallback)){
    const {action,...input}=p,result=await store.settings(actor,scope,action,input);
    if(['shift-open','choose-fallback','changed'].includes(result?.error))return reply(409,{error:result.error});
    const clean=settings(result,scope,breaks);
    return clean?reply(200,clean):reply(403,{error:'denied'});
   }
   return reply(400,{error:'invalid'});
  }catch{return reply(503,{error:'unavailable'});}
 };
}
