import {ISSUER} from './provider-adapters.mjs';
import {readBody} from './session-router.mjs';
export const ENTERPRISE_ROLE='timeax_enterprise_quote_login';
export const ENTERPRISE_RPC='timeax_api.enterprise_quote(text,uuid,text,text,integer,integer,integer)';
export const ENTERPRISE_SQL='SELECT timeax_api.enterprise_quote($1::text,$2::uuid,$3::text,$4::text,$5::integer,$6::integer,$7::integer) AS value';
const syntax='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const uuid=new RegExp('^'+syntax+'$');
const path=new RegExp('^/api/enterprise-quote/('+syntax+')$');
export const enterpriseQuotePath=p=>path.test(p);
const exact=(b,...keys)=>b&&typeof b==='object'&&!Array.isArray(b)&&Object.keys(b).length===keys.length&&keys.every(k=>Object.hasOwn(b,k));
const number=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const revision=n=>number(n,0,2147483646);
const reply=(status,value)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff'}});
export function createEnterpriseQuoteService(lane){
 return async (action,org=null,actor=null,rev=null,seats=null,gross=null)=>{
  const r=await lane.query(ENTERPRISE_SQL,[action,org,actor?.issuer??null,actor?.subject??null,rev,seats,gross]);
  if(r.rows?.length!==1||!r.rows[0].value)throw Error('Quote unavailable');
  return r.rows[0].value;
 };
}
export async function administerEnterpriseQuote(service,b){
 if(!service)return {status:503,body:{error:'unavailable'}};
 if(b.action==='enterprise-quote-list'&&exact(b,'action'))return {status:200,body:await service('list')};
 if(b.action!=='enterprise-quote-offer'||!exact(b,'action','id','revision','gross')||typeof b.id!=='string'||
   !uuid.test(b.id)||!revision(b.revision)||!number(b.gross,100,100000000))return {status:400,body:{error:'invalid'}};
 const v=await service('offer',b.id,null,b.revision,null,b.gross);
 return {status:v.state==='changed'?409:200,body:v};
}
export function createEnterpriseQuoteHandler({origin,service,resolveSession,now=Date.now}){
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
  let action='view',rev=null,seats=null;
  if(write){
   if(request.headers.has('content-encoding')||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')??''))return reply(400,{error:'invalid'});
   let b;try{b=JSON.parse(await readBody(request,1024))}catch{return reply(400,{error:'invalid'})}
   if(!revision(b?.revision))return reply(400,{error:'invalid'});
   if(b.action==='request'&&exact(b,'action','revision','seats')&&number(b.seats,1001,1000000))seats=b.seats;
   else if(b.action!=='accept'||!exact(b,'action','revision'))return reply(400,{error:'invalid'});
   action=b.action;rev=b.revision;
  }
  if(!await active())return reply(401,{error:'login'});
  const v=await service(action,match[1],s,rev,seats);
  if(!await active())return reply(401,{error:'login'});
  if(v.state==='changed')return reply(409,v);
  return v.organizationId===match[1]?reply(200,v):reply(503,{error:'unavailable'});
 }catch(e){return reply(e?.code==='42501'?403:e?.code==='22023'?400:503,{error:'unavailable'})}};
}
