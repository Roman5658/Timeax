import {createECDH,createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import webPush from 'web-push';
import {ISSUER} from './provider-adapters.mjs';

export const PUSH_ROLE='timeax_web_push_login';
export const PUSH_SIGNATURE='timeax_api.web_push(text,text,text,jsonb)';
export const PUSH_SQL='SELECT timeax_api.web_push($1::text,$2::text,$3::text,$4::jsonb) AS value';
const uuid=v=>typeof v==='string'&&v.length===36&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
export function pushDestination(organizationId,payslipId,hoursReminder=false,notificationOnly=false){
 const workspace='/workspace/'+organizationId;
 return uuid(payslipId)
  ?{path:workspace+'/payslips#payslip-'+payslipId,topic:createHash('sha256').update(workspace+':'+payslipId).digest('base64url').slice(0,32)}
  :hoursReminder===true?{path:workspace+'/notifications',topic:createHash('sha256').update(workspace+':hours-reminder').digest('base64url').slice(0,32)}:notificationOnly===true?{path:workspace+'/notifications',topic:createHash('sha256').update(workspace+':bell').digest('base64url').slice(0,32)}:{path:workspace+'/messages',topic:'timeax-bell'};
}
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const bytes=(s,len)=>{
 if(typeof s!=='string'||!/^[A-Za-z0-9_-]+$/.test(s))return null;
 const value=Buffer.from(s,'base64url');
 return value.length===len&&value.toString('base64url')===s?value:null;
};
const endpoint=v=>{
 if(typeof v!=='string'||v.length>1300)return false;
 try{
  const u=new URL(v);
  return u.href===v&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&
   ((u.hostname==='fcm.googleapis.com'&&u.pathname.startsWith('/fcm/send/'))||
    (u.hostname==='updates.push.services.mozilla.com'&&u.pathname.startsWith('/wpush/'))||
    (/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.push\.apple\.com$/.test(u.hostname)&&u.pathname.length>16))&&
   /^\/[A-Za-z0-9_:\-/.]+$/.test(u.pathname);
 }catch{return false}
};
export function validatePushSubscription(v){
 if(!exact(v,['endpoint','keys'])||!endpoint(v.endpoint)||!exact(v.keys,['p256dh','auth'])||!bytes(v.keys.auth,16))return false;
 const key=bytes(v.keys.p256dh,65);if(!key||key[0]!==4)return false;
 try{
  const e=createECDH('prime256v1');e.generateKeys();e.computeSecret(key);return true}catch{return false}
}
const labels={en:'New notification in Timeax',ru:'Новое уведомление в Timeax',pl:'Nowe powiadomienie w Timeax',uk:'Нове сповіщення в Timeax'};
const reminderLabels={en:'Please enter your working hours in Timeax.',ru:'Пожалуйста, внесите свои рабочие часы в Timeax.',pl:'Wpisz swoje godziny pracy w Timeax.',uk:'Будь ласка, внесіть свої робочі години в Timeax.'};
const diagnostic=(report,event)=>{try{report?.({...event,at:new Date().toISOString()})}catch{}};
const appleReasons=new Set(['BadTtl','BadUrgency','BadWebPushRequest','BadWebPushTopic','VapidPkHashMismatch','BadAuthorizationHeader','BadJwtToken','BadVapidPublicKey','BadPath','PayloadTooLarge']);
async function appleReason(response){
 const reader=response.body?.getReader();
 if(!reader)return;
 const parts=[];let bytes=0,timer;
 try{
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),750)});
  for(;;){
   const part=await Promise.race([reader.read(),deadline]);
   if(part.done)break;
   bytes+=part.value.length;if(bytes>1024)return;parts.push(part.value);
  }
  const reason=JSON.parse(Buffer.concat(parts).toString('utf8'))?.reason;
  if(appleReasons.has(reason))return reason;
 }catch{}finally{clearTimeout(timer);void reader.cancel().catch(()=>{});}
}

export function createPushSender({publicKey,privateKey,subject='mailto:push@timeax.pl',report},fetchImpl=fetch){
 const pub=bytes(publicKey,65),key=bytes(privateKey,32);
 if(!pub||!key||!/^mailto:[A-Za-z0-9._+-]+@timeax\.pl$/.test(subject))throw Error('Invalid Web Push configuration');
 const e=createECDH('prime256v1');e.setPrivateKey(key);
 if(!timingSafeEqual(e.getPublicKey(),pub))throw Error('Invalid Web Push keys');
 return async job=>{
  if(!validatePushSubscription(job.subscription)||!uuid(job.organizationId)){
   diagnostic(report,{phase:'delivery',provider:'unknown',outcome:'invalid-job'});return 'discard';
  }
  const host=new URL(job.subscription.endpoint).hostname;
  const provider=host==='fcm.googleapis.com'?'google':host==='updates.push.services.mozilla.com'?'mozilla':'apple';
  let r;
  try{
   const reminder=job.hoursReminder===true&&!uuid(job.payslipId),copy=reminder?reminderLabels:labels;
   const {path,topic}=pushDestination(job.organizationId,job.payslipId,reminder,job.notificationOnly===true);
   const details=webPush.generateRequestDetails(job.subscription,JSON.stringify({
    body:copy[job.language]??copy.en,path
   }),{TTL:3600,urgency:'normal',topic,vapidDetails:{subject,publicKey,privateKey}});
   r=await fetchImpl(details.endpoint,{method:'POST',headers:details.headers,body:details.body,redirect:'error',signal:AbortSignal.timeout(8000)});
  }catch(error){diagnostic(report,{phase:'delivery',provider,outcome:'transport-error'});throw error}
  const result=r.ok?'delivered':r.status===404||r.status===410?'expired':r.status===429||r.status>=500?'retry':'discard';
  const reason=provider==='apple'&&r.status===400?await appleReason(r):undefined;
  diagnostic(report,{phase:'delivery',provider,status:r.status,outcome:result==='delivered'?'provider-accepted':result,...(reason?{reason}:{})});
  if(!r.bodyUsed&&!r.body?.locked)await r.body?.cancel();
  return result;
 };
}
export function createPushService({origin,lane,publicKey,send,interval=10000,report}){
 const call=async (action,input={},s=null)=>{
  const r=await lane.query(PUSH_SQL,[s?.issuer??null,s?.subject??null,action,JSON.stringify(input)]);
  if(r.rows?.length!==1||!r.rows[0]?.value)throw Error('Push operation unavailable');
  return r.rows[0].value;
 };
 const idleCeiling=Math.max(interval,Math.min(interval*3,30_000));
 const failureCeiling=Math.max(interval,120_000);
 let timer,run,busy=false,idleDelay=interval,failureDelay=0;
 function schedule(delay){
  if(!run||busy||timer!==undefined)return;
  timer=setTimeout(()=>{timer=undefined;void tick()},delay);
  timer.unref();
 }
 const lastQueueError={claim:0,finish:0};
 function queueError(phase){
  if(Date.now()-lastQueueError[phase]<60_000)return;
  lastQueueError[phase]=Date.now();diagnostic(report,{phase,outcome:'queue-error'});
 }
 async function tick(){
  if(!run||busy)return;
  const generation=run,started=Date.now();busy=true;
  let nextDelay=interval,failed=false;
  try{
   const lease=randomUUID(),jobs=await call('claim',{lease});
   if(!Array.isArray(jobs)||jobs.length>12){failed=true;queueError('claim');return}
   if(jobs.length===0){nextDelay=Math.min(idleCeiling,idleDelay*2);return}
   // Deliver in parallel, but reserve DB headroom: a batch of twelve
   // provider receipts must not open twelve concurrent PostgreSQL connections.
   const completionQueues=[Promise.resolve(),Promise.resolve()];
   const results=await Promise.allSettled(jobs.filter(j=>uuid(j?.id)).map(async(job,index)=>{
    let outcome;try{outcome=await send(job)}catch{outcome='retry'}
    const slot=index%completionQueues.length;
    const completion=completionQueues[slot].then(()=>call('finish',{id:job.id,lease,outcome}));
    completionQueues[slot]=completion.catch(()=>{});
    await completion;
   }));
   if(results.some(result=>result.status==='rejected')){failed=true;queueError('finish')}
  }catch{failed=true;queueError('claim')}finally{
   busy=false;
   // Always finish a claimed lease. A stopped generation cannot rearm itself;
   // if a new run already started, it can schedule now without overlap.
   if(generation!==run)schedule(interval);
   else if(failed){
    // Give the database a quiet period after the failed operation completes.
    // Keep retries separate from healthy idle polling and never drop a lease.
    failureDelay=Math.min(failureCeiling,Math.max(idleDelay,interval*2,failureDelay*2));
    schedule(failureDelay);
   }else{
    failureDelay=0;idleDelay=nextDelay;
    // Keep the original start-to-start cadence for active work, skipping
    // missed slots while a claim or delivery is still running.
    const elapsed=Math.max(0,Date.now()-started);
    schedule(nextDelay-elapsed%nextDelay);
   }
  }
 }
 const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store',Vary:'Cookie'}});
 return {
  start(){if(!run){run=Symbol();idleDelay=interval;failureDelay=0;schedule(interval)}},
  stop(){run=undefined;clearTimeout(timer);timer=undefined},
  routes(resolve){return async request=>{
   const u=new URL(request.url),write=request.method==='POST';
   if(u.origin!==origin||u.pathname!=='/api/web-push'||u.search||u.hash||!['GET','POST'].includes(request.method)||
    (write?request.headers.get('origin')!==origin:request.headers.has('origin')&&request.headers.get('origin')!==origin)||
    request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin')return reply(403,{error:'denied'});
   try{
    const s=await resolve(request);
    if(s?.state!=='verified'||s.issuer!==ISSUER||!await s.isActive())return reply(401,{error:'login'});
    if(!/^[a-f0-9]{64}$/.test(s.pushSessionKey??''))return s.workerSessionCanUpgrade===true?reply(409,{error:'registration-session'}):reply(403,{error:'unavailable'});
    if(!write)return reply(200,{publicKey});
    if(request.headers.get('content-type')?.split(';')[0]!=='application/json'||!request.body||request.headers.has('content-encoding'))return reply(400,{error:'invalid'});
    const reader=request.body.getReader();let parts=[],size=0,alarm;
    try{
     const timeout=new Promise((_,reject)=>{alarm=setTimeout(()=>reject(Error()),1500)});
     for(;;){const r=await Promise.race([reader.read(),timeout]);if(r.done)break;size+=r.value.length;if(size>4096)return reply(400,{error:'invalid'});parts.push(r.value)}
     let b;try{b=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(parts)))}catch{return reply(400,{error:'invalid'})}
     const session=s.pushSessionKey;
     if(!await s.isActive())return reply(401,{error:'login'});
     if(exact(b,['action','subscription','language'])&&b.action==='enable'&&validatePushSubscription(b.subscription)&&Object.hasOwn(labels,b.language))
      return reply(200,await call('enable',{session,language:b.language,...b.subscription},s));
     if(exact(b,['action','endpoint'])&&['disable','status'].includes(b.action)&&endpoint(b.endpoint))
      return reply(200,await call(b.action,{session,endpoint:b.endpoint},s));
     return reply(400,{error:'invalid'});
    }finally{clearTimeout(alarm);void reader.cancel().catch(()=>{})}
   }catch(e){return reply(e?.code==='42501'?403:503,{error:'unavailable'})}
  }}
 };
}

// Startup checks for the background worker are separate from sign-in. Do not
// enable its real routes or deliveries until its scoped lane is attested.
export function createDeferredPushService({initialize,recoverable,startupDelay=1500}){
 let service=null,running=false,disabled=false,inFlight=false,timer,delay=10_000;
 function schedule(ms){
  if(!running||disabled||service||inFlight||timer!==undefined)return;
  timer=setTimeout(()=>{timer=undefined;void activate()},ms);
  timer.unref();
 }
 async function activate(){
  if(!running||disabled||service||inFlight)return;
  inFlight=true;
  let nextDelay=delay;
  try{
   service=await initialize();
   if(running)service.start();
  }catch(error){
   if(!recoverable(error))disabled=true;
   else delay=Math.min(120_000,delay*2);
  }finally{inFlight=false;schedule(nextDelay)}
 }
 return {
  start(){if(running)return;running=true;if(service)service.start();else schedule(startupDelay)},
  stop(){running=false;clearTimeout(timer);timer=undefined;service?.stop()},
  routes(resolve){
   let handler;
   return async request=>{
    if(!service)return Response.json({error:'unavailable'},{status:503,headers:{'Cache-Control':'private, no-store',Vary:'Cookie'}});
    handler??=service.routes(resolve);
    return handler(request);
   };
  }
 };
}
