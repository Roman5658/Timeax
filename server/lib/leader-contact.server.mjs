import {ISSUER} from './provider-adapters.mjs';
import {normalizePublicEmail} from './public-email-provider.mjs';
export const LEADER_CONTACT_ROLE='timeax_leader_contact_login';
export const LEADER_CONTACT_RPC='timeax_api.leader_contact(uuid,uuid,uuid,text,text)';
export const LEADER_CONTACT_SQL='SELECT timeax_api.leader_contact($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS value';
const id='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const path=new RegExp('^/api/leader-contact/('+id+')/('+id+')/('+id+')$');
export const leaderContactPath=p=>path.test(p);
const reply=(status,value)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff'}});
export function createLeaderContactHandler({origin,lane,resolveSession,now=Date.now}){
 return async request=>{try{
  const url=new URL(request.url),match=path.exec(url.pathname);
  if(url.origin!==origin||url.search||url.hash||!match)return reply(404,{error:'not-found'});
  if(request.method!=='GET')return reply(405,{error:'not-allowed'});
  const from=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
  if((from!==null&&from!==origin)||(site!==null&&site!=='same-origin')||
    [...request.headers.keys()].some(k=>/^(authorization|forwarded|x-forwarded-.*|x-role|x-subject|x-issuer|x-tenant.*|x-timeax-.*)$/.test(k)))return reply(403,{error:'denied'});
  const s=await resolveSession(request);
  const active=async()=>!request.signal.aborted&&s?.issuer===ISSUER&&s.state==='verified'&&s.emailConfirmed===true&&
   s.isAnonymous===false&&s.expiresAt>now()&&typeof s.isActive==='function'&&await s.isActive()===true;
  if(!await active())return reply(s?.state==='unavailable'?503:401,{error:'login'});
  const [,organizationId,siteId,leaderId]=match;
  const r=await lane.query(LEADER_CONTACT_SQL,[organizationId,siteId,leaderId,s.issuer,s.subject]);
  if(!await active())return reply(401,{error:'login'});
  const v=r.rows?.length===1?r.rows[0].value:null;
  if(v?.organizationId!==organizationId||v.siteId!==siteId||v.leaderId!==leaderId||
    (v.email!==null&&!normalizePublicEmail(v.email)))return reply(503,{error:'unavailable'});
  return reply(200,{organizationId,siteId,leaderId,email:v.email===null?null:normalizePublicEmail(v.email)});
 }catch(e){return reply(e?.code==='42501'?403:503,{error:'unavailable'})}};
}
