// Detached HTTP boundary: never attach this handler without a reviewed,
// transactional store integrating exact site authorization and replay ledger.
import {createHmac,timingSafeEqual} from 'node:crypto';
import {validTap} from './queue.mjs';
const subjectOK=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const hashOK=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const preparePath='/api/nfc/stationary-clock/offline/prepare',submitPath='/api/nfc/stationary-clock/offline/submit',statusPath='/api/nfc/stationary-clock/offline/status',reviewPath='/api/nfc/stationary-clock/offline/review';
const day=86400000;
const headers={'Cache-Control':'no-store, private','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',Vary:'Cookie'};
const json=(status,data)=>Response.json(data,{status,headers});
async function bodyOf(request){
 if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')??'')||request.headers.has('content-encoding')||!request.body)throw Error('invalid');
 const size=request.headers.get('content-length');if(size!==null&&(!/^\d{1,4}$/.test(size)||Number(size)>2048))throw Error('invalid');
 const reader=request.body.getReader(),chunks=[];let total=0,timer;
 try{const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),2500)});for(;;){const r=await Promise.race([reader.read(),timeout]);if(r.done)break;total+=r.value.length;if(total>2048)throw Error('size');chunks.push(r.value)}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))}finally{clearTimeout(timer);void reader.cancel().catch(()=>{})}
}
export function createOfflineReviewHandler({origin,issuer,ticketKey,resolveSession,verifyTap,store,now=Date.now,leaseMs=7*day}={}){
 if(new URL(origin).origin!==origin||new URL(origin).protocol!=='https:'||typeof issuer!=='string'||!issuer||!Buffer.isBuffer(ticketKey)||ticketKey.length<32||typeof resolveSession!=='function'||typeof verifyTap!=='function'||typeof store?.eligible!=='function'||typeof store?.submit!=='function'||!Number.isSafeInteger(leaseMs)||leaseMs<1||leaseMs>7*day)throw Error('offline-review-dependencies-required');
 const mac=(domain,data)=>createHmac('sha256',ticketKey).update(domain+'\0'+data).digest('hex');
 const ownerFor=s=>mac('timeax-offline-owner-v1',issuer+'\0'+s);
 function issue(owner,time){const p={v:1,owner,iat:time,exp:time+leaseMs};const encoded=Buffer.from(JSON.stringify(p)).toString('base64url');return {owner,ticket:encoded+'.'+mac('timeax-offline-ticket-v1',encoded),expiresAt:p.exp}}
 function decode(ticket,owner){
  if(typeof ticket!=='string'||ticket.length>600)return null;
  const match=/^([A-Za-z0-9_-]+)\.([a-f0-9]{64})$/.exec(ticket);if(!match)return null;
  if(!timingSafeEqual(Buffer.from(match[2],'hex'),Buffer.from(mac('timeax-offline-ticket-v1',match[1]),'hex')))return null;
  try{const p=JSON.parse(Buffer.from(match[1],'base64url').toString('utf8'));return exact(p,['v','owner','iat','exp'])&&p.v===1&&p.owner===owner&&Number.isSafeInteger(p.iat)&&Number.isSafeInteger(p.exp)&&[leaseMs,3*day,7*day].includes(p.exp-p.iat)?p:null}catch{return null}
 }
 const handle=async request=>{
  const u=new URL(request.url);if(u.origin!==origin||u.search||u.hash||![preparePath,submitPath,statusPath,reviewPath].includes(u.pathname))return json(404,{error:'unavailable'});
  if(request.method!=='POST')return json(405,{error:'unavailable'});
  const site=request.headers.get('sec-fetch-site');if(request.headers.get('origin')!==origin||(site!==null&&site!=='same-origin')||[...request.headers.keys()].some(k=>/^(authorization|forwarded|x-forwarded-.*|x-role|x-subject|x-issuer|x-tenant.*|x-timeax-.*)$/i.test(k)))return json(403,{error:'denied'});
  let body;try{body=await bodyOf(request)}catch{return json(400,{error:'invalid'})}
  try{
   const s=await resolveSession(request);
   const active=async()=>!request.signal.aborted&&s?.issuer===issuer&&s.role==='worker'&&s.emailConfirmed===true&&s.isAnonymous===false&&subjectOK(s.subject)&&hashOK(s.sessionKey)&&hashOK(s.dbSessionDigest)&&Number.isSafeInteger(s.expiresAt)&&s.expiresAt>now()&&typeof s.isActive==='function'&&await s.isActive()===true;
   if(s?.state==='unavailable')return json(503,{error:'unavailable'});
   if(!await active())return json(401,{error:'sign-in'});
   const owner=ownerFor(s.subject),actor={issuer,subject:s.subject,sessionKey:s.sessionKey,dbSessionDigest:s.dbSessionDigest};
   if(u.pathname===statusPath){if(typeof store.status!=='function')return json(404,{error:'unavailable'});if(!exact(body,['ids'])||!Array.isArray(body.ids)||body.ids.length>12||!body.ids.every(subjectOK)||new Set(body.ids).size!==body.ids.length)return json(400,{error:'invalid'});const result=await store.status(actor,body.ids);if(!await active())return json(401,{error:'sign-in'});if(!Array.isArray(result?.items)||result.items.length>body.ids.length||!result.items.every(x=>exact(x,['id','state'])&&body.ids.includes(x.id)&&['pending_review','approved','rejected'].includes(x.state)))return json(409,{error:'unavailable'});return json(200,result)}
   if(u.pathname===reviewPath){if(typeof store.review!=='function')return json(404,{error:'unavailable'});if(!exact(body,['organizationId','action','input'])||!subjectOK(body.organizationId)||!['list','approve','reject'].includes(body.action))return json(400,{error:'invalid'});
    const valid=body.action==='list'?exact(body.input,[]):body.action==='reject'?exact(body.input,['id'])&&subjectOK(body.input.id):exact(body.input,['startId','startSource','endId'])&&subjectOK(body.input.startId)&&subjectOK(body.input.endId)&&['offline','online'].includes(body.input.startSource);
    if(!valid)return json(400,{error:'invalid'});const result=await store.review(actor,body.organizationId,body.action,body.input);if(!await active())return json(401,{error:'sign-in'});return result&&typeof result==='object'?json(200,result):json(409,{error:'unavailable'});
   }
   if(u.pathname===preparePath){if(!exact(body,[]))return json(400,{error:'invalid'});if(await store.eligible(actor)!==true||!await active())return json(403,{error:'not-enabled'});return json(200,issue(owner,now()))}
   if(!exact(body,['id','owner','proof','action','observedAt','ticket'])||!subjectOK(body.id)||body.owner!==owner||!validTap(body.proof)||!['start','end'].includes(body.action)||!Number.isSafeInteger(body.observedAt))return json(400,{error:'invalid'});
   const lease=decode(body.ticket,owner),time=now();
   // Allows delayed submission after enrollment expiry, within fourteen days;
   // never trusts client clock as payroll evidence. Expired captures need review
   // through the normal manual fallback; the client retains pending records.
   if(!lease||body.observedAt<lease.iat-60000||body.observedAt>lease.exp||body.observedAt>time+60000||time-body.observedAt>14*day)return json(409,{error:'review-required'});
   const proof=await verifyTap({message:body.proof,actor});
   if(!exact(proof,['kind','cardId','counter','tapDigest'])||proof.kind!=='sdm-registered-card'||!subjectOK(proof.cardId)||!hashOK(proof.tapDigest)||!Number.isInteger(proof.counter)||proof.counter<1||proof.counter>0xffffff)return json(409,{error:'review-required'});
   if(!await active())return json(401,{error:'sign-in'});
   // Store owns the exact-site current/historical membership check, generation,
   // counter consumption and retry dedupe in a single transaction. No raw proof
   // or ticket enters the DB. Do not write canonical shift here.
   const result=await store.submit({actor,id:body.id,cardId:proof.cardId,counter:proof.counter,tapDigest:proof.tapDigest,action:body.action,observedAt:body.observedAt,receivedAt:time,issuedAt:lease.iat});
   return exact(result,['id','state'])&&result.id===body.id&&['pending_review','already_recorded'].includes(result.state)?json(200,result):json(409,{error:'review-required'});
  }catch{return json(503,{error:'unavailable'})}
 };
 // Only the already authenticated and successful online record handler calls
 // this internal helper; it adds no new database query or public endpoint.
 Object.defineProperty(handle,'renewForVerifiedSubject',{value:subject=>subjectOK(subject)?issue(ownerFor(subject),now()):null});
 return handle;
}
