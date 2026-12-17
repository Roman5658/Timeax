import {normalizeBillingProfile} from '../../src/modules/subscriptions/domain/billing-profile.mjs';
import {ISSUER} from './provider-adapters.mjs';
import {readBody} from './session-router.mjs';
export const BILLING_PROFILE_ROLE='timeax_billing_profile_login';
export const BILLING_PROFILE_RPC='timeax_api.billing_profile(uuid,text,text,integer,jsonb)';
export const BILLING_PROFILE_SQL='SELECT timeax_api.billing_profile($1::uuid,$2::text,$3::text,$4::integer,$5::jsonb) AS value';
const uuid='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const path=new RegExp('^/api/billing-profile/('+uuid+')$');
export const billingProfilePath=p=>path.test(p);
const reply=(status,value)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff'}});
export function createBillingProfileHandler({origin,lane,resolveSession,now=Date.now}){
 return async request=>{try{
  const url=new URL(request.url),match=path.exec(url.pathname),write=request.method==='POST';
  if(url.origin!==origin||url.search||url.hash||!match)return reply(404,{error:'unavailable'});
  if(!write&&request.method!=='GET')return reply(405,{error:'unavailable'});
  const from=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
  if((write?from!==origin:from!==null&&from!==origin)||(site!==null&&site!=='same-origin')||
    [...request.headers.keys()].some(k=>/^(authorization|forwarded|x-forwarded-.*|x-role|x-subject|x-issuer|x-tenant.*|x-timeax-.*)$/.test(k)))return reply(403,{error:'denied'});
  const s=await resolveSession(request);
  const active=async()=>!request.signal.aborted&&s?.issuer===ISSUER&&s.state==='verified'&&s.emailConfirmed===true&&
    s.isAnonymous===false&&s.expiresAt>now()&&typeof s.isActive==='function'&&await s.isActive()===true;
  if(!await active())return reply(s?.state==='unavailable'?503:401,{error:'login'});
  let revision=null,profile=null;
  if(write){
   if(request.headers.has('content-encoding')||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')??''))return reply(400,{error:'invalid'});
   let b;try{b=JSON.parse(await readBody(request,4096))}catch{return reply(400,{error:'invalid'})}
   if(!b||typeof b!=='object'||Object.keys(b).sort().join(',')!=='profile,revision'||!Number.isInteger(b.revision)||
     b.revision<0||b.revision>=2147483647||!(profile=normalizeBillingProfile(b.profile)))return reply(400,{error:'invalid'});
   revision=b.revision;
  }
  if(!await active())return reply(401,{error:'login'});
  const r=await lane.query(BILLING_PROFILE_SQL,[match[1],s.issuer,s.subject,revision,profile?JSON.stringify(profile):null]);
  if(!await active())return reply(401,{error:'login'});
  const v=r.rows?.[0]?.value;
  if(v?.state==='changed')return reply(409,{error:'changed'});
  if(v?.organizationId!==match[1]||!Number.isInteger(v.revision)||v.revision<0)return reply(503,{error:'unavailable'});
  const legal=v.profile===null?null:normalizeBillingProfile(v.profile);
  if((v.revision===0&&v.profile!==null)||(v.revision>0&&!legal))return reply(503,{error:'unavailable'});
  return reply(200,{organizationId:match[1],revision:v.revision,profile:legal});
 }catch(e){return reply(e?.code==='42501'?403:e?.code==='22023'?400:503,{error:'unavailable'})}};
}
