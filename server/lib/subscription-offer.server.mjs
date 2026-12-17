import {ISSUER} from './provider-adapters.mjs';

export const OFFER_ROLE='timeax_subscription_offer_login';
export const OFFER_RPC='timeax_api.subscription_offer(text,uuid,text,text,integer,integer,integer,integer)';
export const OFFER_SQL='SELECT timeax_api.subscription_offer($1::text,$2::uuid,$3::text,$4::text,$5::integer,$6::integer,$7::integer,$8::integer) AS value';
const idSyntax='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const uuid=new RegExp('^'+idSyntax+'$');
const path=new RegExp('^/api/subscription-offer/('+idSyntax+')$');
export const subscriptionOfferPath=p=>path.test(p);
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const response=(status,v)=>Response.json(v,{status,headers:{'Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff'}});
export function createOfferService(lane){
 return async (action,id,issuer=null,subject=null,gross=null,seats=null,revision=null,days=null)=>{
  const result=(await lane.query(OFFER_SQL,[action,id,issuer,subject,gross,seats,revision,days])).rows?.[0]?.value;
  if(result?.state==='missing'||result?.state==='changed')return result;
  if(result?.organizationId!==id||!integer(result.revision,0,2147483647)||
    (result.offer!==null&&(!integer(result.offer?.gross,100,100000000)||!integer(result.offer?.seats,1,1000000))))throw Error('Invalid quote result');
  if(!integer(result.freeRevision,0,2147483647)||(result.discount!==null&&
   (result.discount?.percent!==50||!integer(result.discount?.paidMonths,1,3)))||
   (result.freePeriod!==null&&(!integer(result.freePeriod?.days,1,365)||!Number.isFinite(Date.parse(result.freePeriod?.startsAt))||
    Date.parse(result.freePeriod?.endsAt)-Date.parse(result.freePeriod?.startsAt)!==result.freePeriod?.days*86400000||typeof result.freePeriod?.active!=='boolean'))||
   (result.trial!==null&&(!Number.isFinite(Date.parse(result.trial?.startsAt))||Date.parse(result.trial?.endsAt)-Date.parse(result.trial?.startsAt)!==14*86400000||typeof result.trial?.active!=='boolean')))throw Error('Invalid quote result');
  return {organizationId:id,revision:result.revision,freeRevision:result.freeRevision,freePeriod:result.freePeriod===null?null:{
    startsAt:result.freePeriod.startsAt,endsAt:result.freePeriod.endsAt,days:result.freePeriod.days,active:result.freePeriod.active},
   discount:result.discount===null?null:{percent:50,paidMonths:result.discount.paidMonths},
   trial:result.trial===null?null:{startsAt:result.trial.startsAt,endsAt:result.trial.endsAt,active:result.trial.active},offer:result.offer===null?null:{gross:result.offer.gross,seats:result.offer.seats,revision:result.revision}};
 };
}
// Invoked only after owner-key validation in account-admin.
export async function administerOffer(service,v){
 if(!service)return {status:503,body:{error:'unavailable'}};
 const cmd=v.action.slice('subscription-offer-'.length),base=['action','id'];
 const keys=cmd==='save'?[...base,'gross','seats','revision']:cmd==='free-grant'?[...base,'days','revision']:cmd==='withdraw'?[...base,'revision']:base;
 if(!exact(v,keys)||typeof v.id!=='string'||!uuid.test(v.id)||
    (cmd!=='read'&&!integer(v.revision,0,2147483646))||
    (cmd==='free-grant'&&!integer(v.days,1,365))||
    (cmd==='save'&&(!integer(v.gross,100,100000000)||!integer(v.seats,1,1000000))))return {status:400,body:{error:'invalid'}};
 const r=await service(cmd,v.id,null,null,v.gross??null,v.seats??null,v.revision??null,v.days??null);
 return r.state==='missing'?{status:404,body:{error:'missing'}}:r.state==='changed'?{status:409,body:{error:'changed'}}:{status:200,body:r};
}
export function createSubscriptionOfferHandler({origin,service,resolveSession,now=Date.now}){
 return async request=>{
  try{
   const url=new URL(request.url),match=path.exec(url.pathname),from=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
   if(url.origin!==origin||url.search||url.hash||!match)return response(404,{error:'unavailable'});
   if(request.method!=='GET')return response(405,{error:'unavailable'});
   if((from!==null&&from!==origin)||(site!==null&&site!=='same-origin')||
     [...request.headers.keys()].some(k=>/^(authorization|forwarded|x-forwarded-.*|x-role|x-subject|x-issuer|x-tenant.*|x-timeax-.*)$/.test(k)))return response(403,{error:'denied'});
   const s=await resolveSession(request);
   const active=()=>!request.signal.aborted&&s?.issuer===ISSUER&&s.state==='verified'&&s.emailConfirmed===true&&s.isAnonymous===false&&s.expiresAt>now()&&s.isActive();
   if(!await active())return response(401,{error:'login'});
   const result=await service('view',match[1],s.issuer,s.subject);
   if(!await active())return response(401,{error:'login'});
   if(result.state==='missing')return response(404,{error:'unavailable'});
   return response(200,{organizationId:match[1],offer:result.offer,discount:result.discount,trial:result.trial,freePeriod:result.freePeriod});
  }catch(e){return response(e?.code==='42501'?403:503,{error:'unavailable'})}
 };
}
