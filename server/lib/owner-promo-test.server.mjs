import {createHash,timingSafeEqual} from 'node:crypto';
import {capacityForExtras,initialSubscriptionQuote,promotionalGross,promotionalPaidMonths,standardPackages} from '../../src/modules/subscriptions/domain/package-pricing.ts';
import {ISSUER} from './provider-adapters.mjs';
import {normalizePublicEmail} from './public-email-provider.mjs';
import {readBody} from './session-router.mjs';

const path=/^\/api\/timeax\/subscription-promo\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const validUuid=v=>typeof v==='string'&&uuid.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
const sha=/^[0-9a-f]{64}$/;
const codePattern=/^[A-Za-z0-9_-]{20,100}$/;
const digest=value=>createHash('sha256').update(value,'utf8').digest();
const reply=(status,value,more={})=>Response.json(value,{status,headers:{
 'Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff',...more
}});
const notFound=()=>reply(404,{error:'not-found'});
export const ownerPromoTestPath=value=>path.test(value);

/** Explicit opt-in; digest or UUID selection is never added to public browser configuration. */
export function ownerPromoTestConfig(env){
 if(env?.TIMEAX_OWNER_PROMO_TEST_MODE!=='owner-quote-v1')return null;
 const subject=env.TIMEAX_OWNER_PROMO_TEST_SUBJECT??'',emailSha=env.TIMEAX_OWNER_PROMO_TEST_EMAIL_SHA256??'',codeSha=env.TIMEAX_OWNER_PROMO_TEST_CODE_SHA256??'';
 if(!(subject||emailSha)||(subject&&!validUuid(subject))||(emailSha&&!sha.test(emailSha))||!sha.test(codeSha))return null;
 return {subject,emailSha,codeSha};
}

/** Reusable owner-only quote. No payment, mail, campaign reservation, persistence or entitlement. */
export function createOwnerPromoTestHandler({origin,config,store,resolveSession,now=Date.now}){
 const url=new URL(origin);
 const {subject,emailSha,codeSha}=config;
 if(url.origin!==origin||url.protocol!=='https:'||!(subject||emailSha)||(subject&&!validUuid(subject))||(emailSha&&!sha.test(emailSha))||
  !sha.test(codeSha)||typeof store?.get!=='function'||typeof resolveSession!=='function')throw TypeError('Invalid test promo configuration');
 const expectedCode=Buffer.from(codeSha,'hex'),expectedEmail=emailSha?Buffer.from(emailSha,'hex'):null;
 let attempts=0,windowStart=now();
 return async request=>{
  try{
   const url=new URL(request.url),match=path.exec(url.pathname),post=request.method==='POST';
   if(url.origin!==origin||url.search||url.hash||!match||!validUuid(match[1]))return notFound();
   if(request.method!=='GET'&&!post)return reply(405,{error:'not-allowed'});
   const site=request.headers.get('sec-fetch-site'),from=request.headers.get('origin');
   if((post?from!==origin:from!==null&&from!==origin)||(site!==null&&site!=='same-origin')||
    [...request.headers.keys()].some(k=>/^(authorization|forwarded|x-forwarded-.*|x-role|x-subject|x-issuer|x-tenant.*|x-timeax-.*)$/.test(k)))return notFound();
   const s=await resolveSession(request);
   const active=async()=>!request.signal.aborted&&s?.issuer===ISSUER&&s.state==='verified'&&validUuid(s.subject)&&s.emailConfirmed===true&&
    s.isAnonymous===false&&Number.isSafeInteger(s.expiresAt)&&s.expiresAt>now()&&typeof s.isActive==='function'&&await s.isActive()===true;
   if(!await active())return notFound();
   const email=normalizePublicEmail(s.email);
   if((subject&&s.subject!==subject)||(expectedEmail&&(!email||!timingSafeEqual(expectedEmail,digest(email)))))return notFound();
   // Only the configured verified owner can spend this bounded existing read-lane budget.
   const at=now();
   if(at-windowStart>=60_000){attempts=0;windowStart=at}
   if(attempts>=36)return reply(429,{error:'try-later'},{'Retry-After':'60'});
   attempts++;
   const organizationId=match[1];
   const access=await store.get({issuer:s.issuer,subject:s.subject},organizationId);
   if(!await active())return notFound();
   if(access?.state!=='ready'||access.organization?.id!==organizationId||
    !['agency','factory'].includes(access.organization.kind)||!validUuid(access.membership?.id)||
    access.membership.role!==access.organization.kind+'_admin')return notFound();
   if(!post)return reply(200,{available:true,organizationId});
   if(request.headers.has('content-encoding')||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')??''))
    return reply(400,{error:'invalid'});
   let b;try{b=JSON.parse(await readBody(request,1024))}catch{return reply(400,{error:'invalid'})}
   if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).sort().join(',')!=='baseSeats,code,extraSeats')
    return reply(400,{error:'invalid'});
   const plan=standardPackages.find(p=>p.seats===b.baseSeats);
   if(!plan||!Number.isInteger(b.extraSeats)||b.extraSeats<0||b.extraSeats>capacityForExtras(plan.seats))
    return reply(400,{error:'invalid'});
   if(!await active())return notFound();
   if(typeof b.code!=='string'||!codePattern.test(b.code)||!timingSafeEqual(expectedCode,digest(b.code)))
    return reply(200,{state:'invalid'});
   const regularGross=initialSubscriptionQuote(plan,b.extraSeats).gross,percent=50;
   return reply(200,{state:'eligible',organizationId,baseSeats:plan.seats,extraSeats:b.extraSeats,currency:'PLN',percent,
    paidMonths:promotionalPaidMonths,monthlyGross:promotionalGross(regularGross,percent,0),regularGross});
  }catch{return reply(503,{error:'unavailable'})}
 };
}
