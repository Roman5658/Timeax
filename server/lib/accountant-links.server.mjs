import {createHmac,timingSafeEqual} from 'node:crypto';
import {ISSUER} from './provider-adapters.mjs';
import {readBody} from './session-router.mjs';
import {createPayslipsHandler} from './payslips.server.mjs';
import {createAbuseGate,publicRequestSource} from './public-abuse-gate.mjs';

export const ACCOUNTANT_LINK_ISSUER='timeax:accountant-link:v1';
export const ACCOUNTANT_LINK_SESSION=Symbol('Timeax verified accountant link session');
// A copied link is a bearer credential, so it now expires: the expiry is
// inside the signed token (linkId.expirySeconds.signature), checked at
// exchange before any database read. Copying again mints a fresh 30-day
// token for the same revocable link; revocation still kills every token
// and open session immediately via the database check.
export const ACCOUNTANT_LINK_TTL_SECONDS=30*24*3600;
// Links copied before expiry existed carry no expiry (linkId.signature).
// They keep working until this fixed cutoff — 30 days after the expiry
// rollout — then exchange answers link-expired and the company copies a
// fresh link. A fixed date (not "30 days after first use") keeps the
// deadline identical across restarts and deploys.
export const ACCOUNTANT_LINK_LEGACY_UNTIL=Date.parse('2027-02-01T00:00:00Z');
const cookieName='__Secure-timeax-accountant';
const routeBase='/api/accountant-link';
const lifetime=8*3600;
const uuid='[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
const id=s=>typeof s==='string'&&new RegExp('^'+uuid+'$').test(s);
const companyRoute=new RegExp('^/api/company-accountants/('+uuid+')/(list|create|copy|revoke|thread|send)$');
const accountantPay=new RegExp('^'+routeBase+'/payslips/('+uuid+')/('+uuid+')/(context|save|issue|staff-publication-history|read/'+uuid+')$');
const accountChat=new RegExp('^'+routeBase+'/(thread|send)/('+uuid+')$');
const hex=/^[0-9a-f]{64}$/;
const reply=(status,data,cookie,maxAge=lifetime,headers={})=>{
 const r=Response.json(data,{status,headers:{'Cache-Control':'no-store, private',Vary:'Cookie','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',...headers}});
 if(cookie)r.headers.set('Set-Cookie',cookieName+'='+cookie+'; Max-Age='+maxAge+'; Path='+routeBase+'/; HttpOnly; Secure; SameSite=Strict');
 return r;
};
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const equal=(a,b)=>typeof a==='string'&&hex.test(a)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const payload=async request=>{try{return JSON.parse(await readBody(request,12000))}catch{return null}};
function active(s,now){return s?.state==='verified'&&s.issuer===ISSUER&&s.emailConfirmed===true&&s.isAnonymous===false&&s.expiresAt>now()&&typeof s.isActive==='function';}
export const isAccountantLinkRoute=path=>companyRoute.test(path)||accountantPay.test(path)||accountChat.test(path)||[routeBase+'/exchange',routeBase+'/session'].includes(path);
export function createAccountantLinkHandler({origin,team,payroll,key,resolveSession,now=Date.now,
 audit=event=>console.info('[timeax-accountant-audit] '+JSON.stringify(event))}){
 const mac=(purpose,v)=>createHmac('sha256',Buffer.from(key,'base64url')).update('timeax/accountant/v1/'+purpose+'/'+v).digest('hex');
 const linkValue=linkId=>{
  const expiry=Math.floor(now()/1000)+ACCOUNTANT_LINK_TTL_SECONDS;
  return {link:linkId+'.'+expiry+'.'+mac('link',linkId+'.'+expiry),
   expiresAt:new Date(expiry*1000).toISOString()};
 };
 // Returns {linkId,expiresAtMs} for a genuine token, 'expired' for a
 // genuine token past its deadline, or null for anything else. Signature
 // is verified before the expiry is trusted or reported.
 function parseLinkToken(token){
  if(typeof token!=='string')return null;
  const parts=token.split('.');
  if(parts.length===3){
   const [linkId,seconds,sig]=parts;
   if(!id(linkId)||!/^\d{10}$/.test(seconds)||!equal(sig,mac('link',linkId+'.'+seconds)))return null;
   const expiresAtMs=Number(seconds)*1000;
   if(expiresAtMs>now()+(ACCOUNTANT_LINK_TTL_SECONDS+86400)*1000)return null;
   return expiresAtMs<=now()?'expired':{linkId,expiresAtMs};
  }
  if(parts.length===2){
   const [linkId,sig]=parts;
   if(!id(linkId)||!equal(sig,mac('link',linkId)))return null;
   return now()>=ACCOUNTANT_LINK_LEGACY_UNTIL?'expired':{linkId,expiresAtMs:ACCOUNTANT_LINK_LEGACY_UNTIL};
  }
  return null;
 }
 const grant=(linkId,expiry)=>linkId+'.'+expiry+'.'+mac('cookie',linkId+'.'+expiry);
 const validate=(v,linkId)=>v?.id===linkId&&id(v.organizationId)&&id(v.memberId)&&typeof v.name==='string'&&typeof v.companyName==='string';
 const invokeAccountant=(linkId,action,data={})=>team.invoke({issuer:ACCOUNTANT_LINK_ISSUER,subject:linkId},'accountant-links-'+action,data);
 // Exchange is the one unauthenticated entry point: bound it per source
 // network, per link and globally before any database read.
 const exchangeGate=createAbuseGate({global:120,source:30,target:20,
  activeGlobal:16,activeTarget:4,windowMs:60_000,now});
 async function getProfile(linkId,org){
  const v=await invokeAccountant(linkId,'session',org?{organizationId:org}:{});
  if(!validate(v,linkId)||org&&v.organizationId!==org)throw Error('Unverified link context');
  return v;
 }
 function signedSession(request){
  const matches=(request.headers.get('cookie')??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(cookieName+'='));
  if(matches.length!==1)return null;
  const [linkId,seconds,sig,extra]=matches[0].slice(cookieName.length+1).split('.');
  if(extra!==undefined||!id(linkId)||!/^\d{10}$/.test(seconds)||Number(seconds)*1000<=now()||!equal(sig,mac('cookie',linkId+'.'+seconds)))return null;
  return {linkId,expiresAt:Number(seconds)*1000};
 }
 return async request=>{
  try{
   const u=new URL(request.url),path=u.pathname;
   if(u.origin!==origin||u.search||u.hash||!isAccountantLinkRoute(path))return reply(404,{error:'unavailable'});
   const company=companyRoute.exec(path),pay=accountantPay.exec(path),chat=accountChat.exec(path),action=company?.[2]??pay?.[3]??chat?.[1]??path.split('/').at(-1);
   const get=(!company&&action==='thread')||['session','list','context'].includes(action)||action.startsWith('read/');
   if(request.method!==(get?'GET':'POST'))return reply(405,{error:'unavailable'});
   if((!get||request.headers.has('origin'))&&request.headers.get('origin')!==origin
      ||request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin')return reply(403,{error:'denied'});
   if(company){
    const s=await resolveSession(request);
    if(!active(s,now)||!await s.isActive())return reply(401,{error:'login'});
    const input=action==='list'?{}:await payload(request);
    // Thread reads use the same validated POST contract as other company actions.
    const expected=action==='list'?[]:action==='create'?['id','name']:action==='send'?['id','operationId','text']:['id'];
    if(!exact(input,expected)||(expected.includes('id')&&!id(input.id))
       ||action==='create'&&(typeof input.name!=='string'||input.name.length>100)
       ||action==='send'&&(!id(input.operationId)||typeof input.text!=='string'||input.text.length>2000))return reply(400,{error:'invalid'});
    const v=await team.invoke(s,'accountant-links-'+action,{...input,organizationId:company[1]});
    if(!await s.isActive())return reply(401,{error:'login'});
    return reply(200,action==='copy'&&v?.id===input.id?{id:v.id,...linkValue(v.id)}:v);
   }
   if(action==='exchange'){
    const b=await payload(request);
    const candidate=typeof b?.token==='string'?b.token.split('.')[0]:null;
    const permit=exchangeGate.enter({source:publicRequestSource(request),
     target:id(candidate)?candidate:undefined});
    if(!permit.ok)return reply(429,{error:'rate-limited'},undefined,undefined,
     {'Retry-After':String(permit.retryAfter)});
    try{
     if(!exact(b,['token']))return reply(403,{error:'denied'});
     const parsed=parseLinkToken(b.token);
     if(parsed==='expired')return reply(403,{error:'link-expired'});
     if(!parsed)return reply(403,{error:'denied'});
     const v=await getProfile(parsed.linkId);
     // The session cookie never outlives the link token itself.
     const grantExpiry=Math.min(Math.floor(now()/1000)+lifetime,Math.floor(parsed.expiresAtMs/1000));
     return reply(200,v,grant(parsed.linkId,grantExpiry),grantExpiry-Math.floor(now()/1000));
    }finally{permit.release()}
   }
   const access=signedSession(request);
   if(!access)return reply(401,{error:'login'});
   if((pay&&pay[1]!==access.linkId)||(chat&&chat[2]!==access.linkId))return reply(403,{error:'denied'});
   if(pay){
    const profile=await getProfile(access.linkId,pay[2]);
    const resolver=async()=>({[ACCOUNTANT_LINK_SESSION]:true,state:'verified',isAnonymous:false,expiresAt:access.expiresAt,
     issuer:ACCOUNTANT_LINK_ISSUER,subject:access.linkId,workspaceRole:'accountant',workspaceMembershipId:profile.memberId,
     isActive:async()=>access.expiresAt>now()});
    const handler=createPayslipsHandler({origin,store:payroll,resolveSession:resolver,now,accountantLinkSession:ACCOUNTANT_LINK_SESSION});
    const auditBody=action==='issue'?request.clone():null;
    const response=await handler(new Request(origin+'/api/payslips/'+pay[2]+'/'+action,request));
    if(auditBody&&response.status===200){
     // Audit who issued which payslip through the link and when. Ids only:
     // no names, emails or amounts in the log line.
     const input=await auditBody.json().catch(()=>null);
     try{audit({event:'accountant-payslip-issued',at:new Date(now()).toISOString(),
      linkId:access.linkId,organizationId:pay[2],memberId:profile.memberId,
      ...(id(input?.id)?{payslipId:input.id}:{})})}catch{/* audit must not break issuance */}
    }
    return response;
   }
   if(action==='session')return reply(200,await getProfile(access.linkId));
   if(action==='thread')return reply(200,await invokeAccountant(access.linkId,'thread'));
   const input=await payload(request);
   if(!exact(input,['operationId','text'])||!id(input.operationId)||typeof input.text!=='string'||input.text.length>2000)return reply(400,{error:'invalid'});
   return reply(200,await invokeAccountant(access.linkId,'send',input));
  }catch(e){return reply(e?.code==='42501'?403:e?.code==='22023'?400:e?.code==='23505'?409:503,{error:e?.code==='42501'?'denied':e?.code==='23505'?'conflict':'unavailable'});}
 };
}
