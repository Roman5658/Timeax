import {ISSUER} from './provider-adapters.mjs';
import {validNip} from './worker-enrollment.server.mjs';
export const FACTORY_SQL='SELECT timeax_api.factory_setup($1::text,$2::text,$3::text,$4::jsonb) AS value';
export function createFactorySetupStore(lane){if(typeof lane?.query!=='function')throw Error('Factory RPC lane missing');return {async invoke(actor,action,input){const r=await lane.query(FACTORY_SQL,[actor.issuer,actor.subject,action,JSON.stringify(input)]);if(r.rows?.length!==1||!r.rows[0].value||typeof r.rows[0].value!=='object')throw Error('Invalid factory result');return r.rows[0].value}}}
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
const leaderTeamFields={
 'leader-team-roster':['organizationId','worksiteId'],
 'leader-team-folder':['organizationId','worksiteId','name'],
 'leader-team-claim':['organizationId','worksiteId','workerId','folderId'],
 'leader-team-remove':['organizationId','worksiteId','workerId'],
 'leader-team-admin':['organizationId'],
 'leader-team-name':['organizationId','leaderId','firstName','lastName'],
 'leader-team-disable':['organizationId','leaderId','confirmed'],
 'leader-team-transfer':['organizationId','worksiteId','leaderId','replacementId','confirmed'],
 'leader-team-assign-own':['organizationId','worksiteId','leaderId','workerId','folderId','confirmed'],
};
const teamName=(s,max)=>typeof s==='string'&&s.trim().length>0&&s.length<=max&&!/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(s);
function validLeaderTeam(action,b){
 if(action==='leader-team-roster'&&b&&Object.hasOwn(b,'rosterSummary'))return !Array.isArray(b)&&Object.keys(b).length===3&&uuid(b.organizationId)&&uuid(b.worksiteId)&&b.rosterSummary===true;
 if(action==='leader-team-roster'&&b&&Object.hasOwn(b,'rosterPage')){
  const p=b.rosterPage;
  return !Array.isArray(b)&&Object.keys(b).length===3&&uuid(b.organizationId)&&uuid(b.worksiteId)
   &&p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===4
   &&(p.after===null||uuid(p.after))&&(p.through===null||uuid(p.through)&&(p.after===null||p.through>p.after))
   &&typeof p.query==='string'&&(p.query===''||teamName(p.query,80))
   &&Array.isArray(p.matches)&&p.matches.length<=100&&new Set(p.matches).size===p.matches.length
   &&p.matches.every(v=>uuid(v)&&(p.after===null||v>p.after)&&(p.through===null||v<=p.through))
   &&(p.through===null||p.matches.length===100&&p.matches.includes(p.through));
 } const keys=leaderTeamFields[action];
 if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k)))return false;
 return keys.every(k=>k==='confirmed'?b[k]===true:k==='name'?teamName(b[k],80):k==='firstName'||k==='lastName'?teamName(b[k],60):k==='folderId'&&b[k]===null||uuid(b[k]));
}
const applicationFields={
 'worker-factory-search':['nip'],'worker-factory-apply':['nip','factoryId','firstName','lastName'],'worker-factory-status':[],
 'factory-worker-applications':['organizationId'],'factory-worker-decide':['organizationId','id','decision','worksiteId','confirmed'],
};
function validApplication(action,b){
 const keys=applicationFields[action];
 if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k)))return false;
 if(action==='worker-factory-status')return true;
 if(action==='worker-factory-search')return validNip(b.nip);
 if(action==='worker-factory-apply')return validNip(b.nip)&&uuid(b.factoryId)&&teamName(b.firstName,80)&&teamName(b.lastName,80);
 if(action==='factory-worker-applications')return uuid(b.organizationId);
 return uuid(b.organizationId)&&uuid(b.id)&&b.confirmed===true&&(b.decision==='approve'&&uuid(b.worksiteId)||b.decision==='reject'&&b.worksiteId===null);
}
const rosterFields={
 'factory-roster':['organizationId','worksiteId'],
 'factory-unit-save':['organizationId','worksiteId','id','revision','kind','name','departmentId','leaderId','workers'],
 'factory-unit-archive':['organizationId','worksiteId','id','revision'],
};
function validRoster(action,b){
 const keys=rosterFields[action];
 if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k))||!uuid(b.organizationId)||!uuid(b.worksiteId))return false;
 if(action==='factory-roster')return true;
 const revision=uuid(b.id)&&Number.isSafeInteger(b.revision)&&b.revision>=1&&b.revision<2_147_483_647;
 if(action==='factory-unit-archive')return revision;
 return (revision||b.id===null&&b.revision===null)&&['department','group'].includes(b.kind)&&typeof b.name==='string'&&b.name.trim().length>=1&&b.name.trim().length<=80&&!/[\p{Cc}]/u.test(b.name)
  &&(b.departmentId===null||b.kind==='group'&&uuid(b.departmentId))&&(b.leaderId===null||b.kind==='group'&&uuid(b.leaderId))
  &&Array.isArray(b.workers)&&b.workers.length<=200&&b.workers.every(uuid)&&new Set(b.workers).size===b.workers.length;
}
const companyFields={
 'company-connection-list':['organizationId'],
 'company-connection-search':['organizationId','nip'],
 'company-connection-send':['organizationId','nip','targetId','worksiteId','confirmed'],
 'company-connection-decide':['organizationId','id','decision','worksiteId','confirmed'],
};
function validCompany(action,b){
 const keys=companyFields[action];
 if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k))||!uuid(b.organizationId))return false;
 if(action==='company-connection-list')return true;
 if(action==='company-connection-search')return validNip(b.nip);
 if(b.worksiteId!==null&&!uuid(b.worksiteId))return false;
 if(action==='company-connection-send')return uuid(b.targetId)&&b.targetId!==b.organizationId&&validNip(b.nip)&&b.confirmed===true;
 return uuid(b.id)&&['accept','reject','withdraw'].includes(b.decision)&&b.confirmed===(b.decision==='accept')&&(b.decision==='accept'||b.worksiteId===null);
}
const fields={
 'create-site':['organizationId','name','operationId'],'assign-internal':['worksiteId','membershipId','startsAt'],
 'rename-site':['worksiteId','name'],'transfer-internal':['worksiteId','fromWorksiteId','membershipId','startsAt'],
 'request-connection':['worksiteId','agencyNip'],'approve-connection':['id','confirmed'],'decline-connection':['id'],
 'revoke-connection':['id'],'factory-revoke-connection':['id','organizationId','worksiteId','confirmed'],'invite-leader':['worksiteId','startsAt'],'revoke-invitation':['id'],
 'claim-leader':['code'],'revoke-assignment':['worksiteId','membershipId']
};
const valid=(action,b)=>{
 const keys=fields[action];if(!keys||!b||Array.isArray(b)||typeof b!=='object'||Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k)))return false;
 for(const key of keys){
  const v=b[key];
  if((key==='id'||key.endsWith('Id'))&&!uuid(v))return false;
  if(key==='startsAt'&&(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(v)||!Number.isFinite(Date.parse(v))))return false;
  if(key==='agencyNip'&&!validNip(v))return false;
  if(key==='name'&&(typeof v!=='string'||v.trim().length<1||v.trim().length>120||/[\p{Cc}]/u.test(v)))return false;
  if(key==='confirmed'&&v!==true)return false;
  if(key==='code'&&(typeof v!=='string'||!/^[0-9a-f]{64}$/.test(v)))return false;
 }return true;
};
const reply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store, private',Vary:'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export function createFactorySetupHandler({origin,resolveSession,store=null,agencyOnly=false,productionRoles=false,now=Date.now}){
 const base=new URL(origin);if(base.origin!==origin||base.protocol!=='https:'||typeof resolveSession!=='function')throw Error('Guarded factory dependencies required');
 return async request=>{
  try{
   const url=new URL(request.url),match=url.pathname.match(/^\/api\/factory-setup\/([a-z-]+)$/);
   if(url.origin!==origin||url.search||url.hash||!match)return reply(404,{error:'not-found'});
   const action=match[1],write=action!=='context';
   const applicationAction=Object.hasOwn(applicationFields,action);
   const rosterAction=Object.hasOwn(rosterFields,action), companyAction=Object.hasOwn(companyFields,action), leaderTeamAction=Object.hasOwn(leaderTeamFields,action);
   if((companyAction||action==='factory-revoke-connection')&&!productionRoles)return reply(404,{error:'not-found'});
   if((rosterAction||leaderTeamAction||applicationAction)&&!productionRoles)return reply(404,{error:'not-found'});
   if(agencyOnly&&!productionRoles&&!['context','create-site','approve-connection','decline-connection','revoke-connection','assign-internal','revoke-assignment','transfer-internal','rename-site'].includes(action))return reply(404,{error:'not-found'});
   if(productionRoles&&action!=='context'&&!rosterAction&&!companyAction&&!leaderTeamAction&&!applicationAction&&!Object.hasOwn(fields,action))return reply(404,{error:'not-found'});
   if(request.method!==(write?'POST':'GET'))return reply(405,{error:'not-allowed'});
   const from=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
   if((write?from!==origin:from!==null&&from!==origin)||(site!==null&&site!=='same-origin')||[...request.headers.keys()].some(k=>/^(authorization|forwarded|x-forwarded-.*|x-role|x-subject|x-issuer|x-tenant.*|x-timeax-.*)$/.test(k)))return reply(403,{error:'not-permitted'});
   if(!store)return reply(503,{error:'factory-not-enabled'});
   const s=await resolveSession(request);
   if(s?.state==='unavailable')return reply(503,{error:'session-unavailable'});
   const active=async()=>!request.signal.aborted&&s?.state==='verified'&&s.issuer===ISSUER&&typeof s.subject==='string'&&s.subject.length>0&&s.subject.length<=255&&s.emailConfirmed===true&&s.isAnonymous===false&&Number.isSafeInteger(s.expiresAt)&&s.expiresAt>now()&&typeof s.isActive==='function'&&await s.isActive()===true;
   if(!await active())return reply(401,{error:'valid-session-required'});
   let input={};
   if(write){
    if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')??'')||request.headers.has('content-encoding'))return reply(400,{error:'invalid-request'});
    const reader=request.body?.getReader();if(!reader)return reply(400,{error:'invalid-request'});
    let size=0,parts=[],timer;const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),2500)});
    try{for(;;){const r=await Promise.race([reader.read(),timeout]);if(r.done)break;size+=r.value.length;if(size>(action==='factory-unit-save'?10_240:action==='leader-team-roster'?6144:2048))return reply(400,{error:'invalid-request'});parts.push(r.value)}input=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(parts)))}finally{clearTimeout(timer);void reader.cancel().catch(()=>{})}
    if(!(applicationAction?validApplication(action,input):rosterAction?validRoster(action,input):companyAction?validCompany(action,input):leaderTeamAction?validLeaderTeam(action,input):valid(action,input))||!agencyOnly&&!productionRoles&&['transfer-internal','rename-site'].includes(action))return reply(400,{error:'invalid-request'});
   }
   const actor={issuer:s.issuer,subject:s.subject};
   let value;
   if(agencyOnly&&!productionRoles){
    const c=await store.invoke(actor,'context',{});
    const memberships=c.memberships.filter(m=>m.role==='agency_admin'&&m.kind==='agency');
    const scopes=new Set(memberships.map(m=>m.organizationId));
    const connections=c.connections.filter(v=>scopes.has(v.agencyId));
    const worksites=c.worksites.filter(w=>scopes.has(w.organizationId));
    const workers=c.workers.filter(w=>scopes.has(w.organizationId));
    const owned=worksites.filter(w=>w.ownerId===w.organizationId);
    const assignments=c.assignments.filter(a=>a.role==='worker'&&owned.some(w=>w.id===a.worksiteId&&w.organizationId===a.organizationId));
    if(action==='context')value={memberships,connections,worksites,workers,invitations:[],assignments};
    else{
     const site=owned.find(w=>w.id===input.worksiteId);
     const sameWorker=site&&workers.some(w=>w.id===input.membershipId&&w.organizationId===site.organizationId);
     const allowed=action==='create-site'?scopes.has(input.organizationId)
      :action==='rename-site'?!!site
      :action==='assign-internal'?!!sameWorker
      :action==='transfer-internal'?!!sameWorker&&owned.some(w=>w.id===input.fromWorksiteId&&w.organizationId===site.organizationId)
      :action==='revoke-assignment'?!!site&&assignments.some(a=>a.membershipId===input.membershipId&&a.worksiteId===site.id)
      :connections.some(v=>v.id===input.id);
     if(!allowed||!await active())return reply(403,{error:'not-permitted'});
     value=await store.invoke(actor,action,input);
    }
   }else value=await store.invoke(actor,action,input);
   if(!await active())return reply(401,{error:'valid-session-required'});
   if(applicationAction&&((action==='worker-factory-apply'&&(!uuid(value?.id)||value.state!=='pending'))
    ||(action==='factory-worker-decide'&&(value?.id!==input.id||value.state!==(input.decision==='approve'?'approved':'rejected')))
    ||(action==='factory-worker-applications'&&value?.organizationId!==input.organizationId)))
    return reply(503,{error:'factory-unavailable'});
   if(action==='factory-revoke-connection'&&(value?.id!==input.id||value.state!=='revoked'))
    return reply(503,{error:'factory-unavailable'});
   if(action==='leader-team-assign-own'&&(value?.state!=='assigned'||['organizationId','worksiteId','leaderId','workerId','folderId'].some(key=>value[key]!==input[key])))
    return reply(503,{error:'factory-unavailable'});
   return reply(200,value);
  }catch(e){
   const path=new URL(request.url).pathname;
   if(['/api/factory-setup/factory-revoke-connection','/api/factory-setup/company-connection-decide'].includes(path)&&e?.code==='23505'&&e.message==='connection has open NFC shift')
    return reply(409,{error:'open-nfc-shift'});
   if(path==='/api/factory-setup/company-connection-decide'&&e?.code==='23505'&&e.message==='new reconnect offer required')
    return reply(409,{error:'new-reconnect-offer-required'});
   if(e?.code==='23505')return reply(409,{error:'conflict'});return reply(e?.code==='42501'?403:e?.code==='22023'?400:503,{error:e?.code==='42501'?'not-permitted':'factory-unavailable'})}
 };
}
