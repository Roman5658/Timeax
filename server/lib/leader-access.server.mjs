import {createHmac} from 'node:crypto';
import {ISSUER} from './provider-adapters.mjs';
import {normalizePublicEmail,validNewPassword} from './public-email-provider.mjs';
import {readBody} from './session-router.mjs';

export const LEADER_ACCESS_ROLE='timeax_leader_access_login';
export const LEADER_ACCESS_OWNER='timeax_factory_setup_owner';
export const LEADER_ACCESS_RPC='timeax_api.leader_access(text,text,text,jsonb)';
export const LEADER_ACCESS_SQL='SELECT timeax_api.leader_access($1::text,$2::text,$3::text,$4::jsonb) AS value';
const prefix='/api/leader-access/';
export const leaderAccessPath=path=>['status','prepare','activate'].some(action=>path===prefix+action);
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const exact=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===fields.length&&fields.every(key=>Object.hasOwn(value,key));
const reply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});

export function createLeaderAccess({origin,lane,pepper,now=Date.now}){
 if(new URL(origin).origin!==origin||!origin.startsWith('https:')||typeof lane?.query!=='function'||!Buffer.isBuffer(pepper)||pepper.length!==32)
  throw Error('Scoped leader access configuration required');
 const tag=(...parts)=>createHmac('sha256',pepper).update(JSON.stringify(['timeax/leader-access/v1',...parts])).digest('hex');
 async function execute(actor,action,payload){
  const out=await lane.query(LEADER_ACCESS_SQL,[actor.issuer,actor.subject,action,JSON.stringify(payload)]);
  if(out.rows?.length!==1||!out.rows[0].value||typeof out.rows[0].value!=='object')throw Error('Leader access unavailable');
  return out.rows[0].value;
 }
 async function pending(rawEmail,initialPassword){
  const email=normalizePublicEmail(rawEmail);
  return Boolean(email&&(initialPassword===undefined||validNewPassword(initialPassword))&&
   (await execute({issuer:'',subject:''},'check',{emailTag:tag('email',email),...(initialPassword===undefined?{}:{accessTag:tag('password',email,initialPassword)})})).pending===true);
 }
 // This in-process continuation is created only after the factory start
 // password matches a pending binding. Retain the tags, never the password.
 async function prepareFirstLogin(rawEmail,initialPassword){
  const email=normalizePublicEmail(rawEmail);
  if(!email||!validNewPassword(initialPassword))return null;
  const tags={emailTag:tag('email',email),accessTag:tag('password',email,initialPassword)};
  if((await execute({issuer:'',subject:''},'check',tags)).pending!==true)return null;
  return async identity=>{
   if(identity?.issuer!==ISSUER||!uuid(identity.subject)||identity.emailConfirmed!==true||
      identity.isAnonymous!==false||normalizePublicEmail(identity.email)!==email)throw Error('Verified leader email required');
   const out=await execute(identity,'activate',tags);
   if(!uuid(out.membershipId)||!uuid(out.worksiteId))throw Error('Leader activation unavailable');
   return {membershipId:out.membershipId,worksiteId:out.worksiteId};
  };
 }
 const attempts=new Map();
 function reserveAttempt(subject){
  const at=now();
  for(const [key,value] of attempts)if(value.until<=at)attempts.delete(key);
  const old=attempts.get(subject);
  if(old){if(old.count>=8)return false;old.count++;return true;}
  if(attempts.size>=1000)return false;
  attempts.set(subject,{count:1,until:at+10*60_000});return true;
 }
 return {pending,prepareFirstLogin,handler:resolveSession=>async request=>{
  try{
   const url=new URL(request.url),from=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
   if(url.origin!==origin||url.search||url.hash||!leaderAccessPath(url.pathname))return reply(404,{error:'not-found'});
   const action=url.pathname.slice(prefix.length),read=action==='status';
   if(request.method!==(read?'GET':'POST'))return reply(405,{error:'not-allowed'});
   if((read?from!==null&&from!==origin:from!==origin)||(site!==null&&site!=='same-origin')
     ||[...request.headers.keys()].some(k=>/^(authorization|forwarded|x-forwarded-.*|x-role|x-subject|x-issuer|x-tenant.*|x-timeax-.*)$/.test(k)))return reply(403,{error:'not-permitted'});
   const session=await resolveSession(request);
   const email=normalizePublicEmail(session?.email);
   // isActive is asynchronous even when serving an in-memory password session.
   const verified=async()=>session?.state==='verified'&&session.issuer===ISSUER&&uuid(session.subject)&&email&&email===session.email&&
    session.emailConfirmed===true&&session.isAnonymous===false&&session.expiresAt>now()&&!request.signal.aborted&&await session.isActive()===true;
   if(!await verified())return read?reply(200,{enabled:true,pending:false,freshPassword:false}):reply(401,{error:'login'});
   if(read){
    const hasPending=await pending(email);
    if(!await verified())return reply(401,{error:'login'});
    return reply(200,{enabled:true,pending:hasPending,freshPassword:session.leaderPasswordFresh===true});
   }
   if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')??'')||request.headers.has('content-encoding'))return reply(400,{error:'invalid'});
   let body;try{body=JSON.parse(await readBody(request,2048))}catch{return reply(400,{error:'invalid'})}
   const preparing=action==='prepare',scoped=preparing&&Object.hasOwn(body??{},'workerScope');
   const ownStaff=scoped&&body.workerScope==='own';
   const target=preparing?normalizePublicEmail(body?.email):email;
   if(!target||!exact(body,preparing?['organizationId','worksiteId','startsOn','email','initialPassword',...(scoped?['workerScope']:[])]:['initialPassword'])
      ||scoped&&!['own','agency'].includes(body.workerScope)
      ||!validNewPassword(body.initialPassword)||preparing&&(!uuid(body.organizationId)||!uuid(body.worksiteId)||!day(body.startsOn)))return reply(400,{error:'invalid'});
   if(action==='activate'&&session.leaderPasswordFresh!==true)return reply(428,{error:'fresh-password-required'});
   if(action==='activate'&&!reserveAttempt(session.subject))return reply(429,{error:'try-later'});
   if(!await verified())return reply(401,{error:'login'});
   const scopes=action==='prepare'?{organizationId:body.organizationId,worksiteId:body.worksiteId,startsAt:body.startsOn+'T00:00:00.000Z'}:{};
   // A pre-migration DB must reject this action, never prepare an agency invitation by mistake.
   const out=await execute(session,ownStaff?'prepare-own':action,{...scopes,emailTag:tag('email',target),accessTag:tag('password',target,body.initialPassword)});
   if(action==='prepare'&&out.state==='prepared'&&(!ownStaff||out.workerScope==='own'))return reply(200,{state:'prepared',...(ownStaff?{workerScope:'own'}:{})});
   if(action==='activate'&&uuid(out.membershipId)&&uuid(out.worksiteId))return reply(200,{membershipId:out.membershipId,worksiteId:out.worksiteId});
   return reply(503,{error:'unavailable'});
  }catch(error){
   if(error?.code==='42501')return reply(403,{error:'denied'});
   if(error?.code==='23505')return reply(409,{error:'conflict'});
   if(error?.code==='22023')return reply(400,{error:'invalid'});
   return reply(503,{error:'unavailable'});
  }
 }};
}