import {createHash,createHmac} from 'node:crypto';
import {validWorkerAbsencePageInput,validateWorkerAbsencePage,projectLegacyWorkerAbsencePage} from './worker-absence-page.server.mjs';
import {privateReadResponse} from './private-read-validator.mjs';
import {ISSUER} from './provider-adapters.mjs';
import {validHomeMonth,projectTeamHome} from './team-home.mjs';
import {normalizeTimecard} from './timecards.server.mjs';
import {logDenied} from './denied-log.mjs';
export const TEAM_SQL='SELECT timeax_api.team_workflow($1::text,$2::text,$3::text,$4::jsonb,$5::jsonb) AS value';
// One SQL statement: a later invalid day rolls back every earlier day. Each RPC
// retains its existing auth, revision/event log, and recipient-scope checks.
export const TEAM_RANGE_SQL="SELECT jsonb_build_object('shifts',jsonb_agg(timeax_api.team_workflow($1::text,$2::text,$3::text,d.value,$5::jsonb) ORDER BY d.ordinality)) AS value FROM jsonb_array_elements($4::jsonb) WITH ORDINALITY AS d(value,ordinality)";
export const TEAM_FUNCTION={signature:'timeax_api.team_workflow(text,text,text,jsonb,jsonb)',owner:'timeax_team_owner'};
export function createTeamStore(lane){return {async invoke(s,action,input){const range=action==='schedule-range';const r=await lane.query(range?TEAM_RANGE_SQL:TEAM_SQL,[s.issuer,s.subject,range?'schedule':action,JSON.stringify(input),JSON.stringify({email:s.email,emailConfirmed:s.emailConfirmed===true})]);if(r.rows?.length!==1||!r.rows[0].value)throw Error('Invalid team result');return r.rows[0].value}}}
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\p{Cc}\p{Cs}]/u.test(v.replace(/\n/g,''));
const parseDay=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return NaN;
 const ms=Date.parse(v+'T00:00:00Z');
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v?ms:NaN;
};
export function validTeamMessagePayload(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||!Object.hasOwn(v,'text')||!text(v.text,2000)
  ||Object.keys(v).some(k=>!['text','subject','replyTo'].includes(k)))return false;
 if(Object.hasOwn(v,'subject')&&(!text(v.subject,120)||/[\p{Cc}\p{Cs}]/u.test(v.subject)))return false;
 return !Object.hasOwn(v,'replyTo')||id(v.replyTo);
}
const hash=v=>createHash('sha256').update(v).digest('hex');
export function expandScheduleRange({operationId,siteId,recipients,payload,organizationId}){
 if(!id(operationId)||!id(siteId)||!id(organizationId)||!Array.isArray(recipients)||recipients.length<1||recipients.length>100||!recipients.every(id)||new Set(recipients).size!==recipients.length||!exact(payload,['dateFrom','dateTo','startTime','endTime','weekdays']))return;
 const first=parseDay(payload.dateFrom),last=parseDay(payload.dateTo),n=(last-first)/86_400_000;
 if(!Number.isInteger(n)||n<0||n>30||!Array.isArray(payload.weekdays)||payload.weekdays.length<1||payload.weekdays.length>7||
    !payload.weekdays.every(day=>Number.isSafeInteger(day)&&day>=0&&day<=6)||new Set(payload.weekdays).size!==payload.weekdays.length)return;
 const rows=[],targets=[...recipients].sort();
 for(let offset=0;offset<=n;offset++){
  const date=new Date(first+offset*86_400_000);
  if(!payload.weekdays.includes(date.getUTCDay()))continue;
  const localDate=date.toISOString().slice(0,10);
  const bytes=createHash('sha256').update('timeax/team/schedule-range/v1/'+operationId+'/'+localDate).digest().subarray(0,16);
  bytes[6]=(bytes[6]&15)|0x50;bytes[8]=(bytes[8]&63)|0x80;
  const rowOperation=bytes.toString('hex').replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5');
  const normalized=normalizeTimecard({worksiteId:siteId,operationId:rowOperation,localDate,startTime:payload.startTime,endTime:payload.endTime,breakStatus:'not-taken',breakMinutes:0,breakTreatment:'unpaid',comment:''});
  if(!normalized)return;
  rows.push({organizationId,siteId,recipients:targets,operationId:rowOperation,payload:{...normalized.data,planBatchId:operationId}});
 }
 return rows.length?rows:undefined;
}
const badgeRole=role=>['worker','agency_admin','team_leader','accountant','factory_admin'].includes(role);
const badgeKey=k=>typeof k==='string'&&/^(team-message-|team-notice-)[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(k);
export function validatedTeamBadge(value,org,s){
 if(value?.organizationId!==org||!id(value.membershipId)||!badgeRole(value.role)||s.workspaceRole&&value.role!==s.workspaceRole||s.workspaceMembershipId&&value.membershipId!==s.workspaceMembershipId
   ||!Number.isSafeInteger(value.unread)||value.unread<0||!Array.isArray(value.keys)||value.keys.length>value.unread||new Set(value.keys).size!==value.keys.length||!value.keys.every(badgeKey))return;
 return {organizationId:org,membershipId:value.membershipId,role:value.role,unread:value.unread,keys:value.keys};
}
// Full team context safety cap, far above pilot volumes. Unread incoming
// entries and anything dated today or later (schedule plans, absences)
// are never dropped; only the oldest read history is, and the response
// says so via entriesTruncated/entriesTotal instead of losing it silently.
export const TEAM_CONTEXT_ENTRY_LIMIT=2000;
export function capTeamContextEntries(value,today,limit=TEAM_CONTEXT_ENTRY_LIMIT){
 if(!value||!Array.isArray(value.entries)||value.entries.length<=limit)return value;
 const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)?v:'';
 const keep=new Set();
 value.entries.forEach((entry,index)=>{
  const payload=entry?.payload??{};
  if(entry&&!entry.outgoing&&!entry.read||day(payload.localDate)>=today||day(payload.dateTo)>=today)keep.add(index);
 });
 const rest=value.entries.map((entry,index)=>({entry,index})).filter(({index})=>!keep.has(index))
  .sort((a,b)=>String(b.entry?.createdAt??'').localeCompare(String(a.entry?.createdAt??''))||b.index-a.index);
 for(const {index} of rest){if(keep.size>=limit)break;keep.add(index);}
 if(keep.size>=value.entries.length)return value;
 return {...value,entries:value.entries.filter((_,index)=>keep.has(index)),
  entriesTruncated:true,entriesTotal:value.entries.length};
}
const reply=(status,value)=>Response.json(value,{status,headers:{'Cache-Control':'no-store, private',Vary:'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export function createTeamHandler({origin,resolveSession,store=null,inviteKey,now=Date.now}){
 if(!origin.startsWith('https://')||new URL(origin).origin!==origin)throw Error('HTTPS required');
 return async request=>{let action,role;try{
  const u=new URL(request.url),m=u.pathname.match(/^\/api\/team\/(?:([0-9a-f-]+)\/(context|badge|home|worker-absence-page|read|message|absence|set-absence-routing|schedule|schedule-range|update-plan|cancel|save-template|delete-template|invite-accountant|revoke-accountant)|(accept-accountant))$/);
  if(u.origin!==origin||u.hash||!m||m[1]&&!id(m[1]))return reply(404,{error:'unavailable'});
  const org=m[1];action=m[2]||m[3];const write=!['context','badge','home'].includes(action);
  const month=u.searchParams.get('month');
  if(action==='home'&&(!validHomeMonth(month)||u.searchParams.size!==1))return reply(400,{error:'invalid'});
  if(action!=='home'&&u.search)return reply(404,{error:'unavailable'});
  if(request.method!==(write?'POST':'GET'))return reply(405,{error:'unavailable'});
  if((write?request.headers.get('origin')!==origin:request.headers.has('origin')&&request.headers.get('origin')!==origin)
   ||request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin'
   ||[...request.headers.keys()].some(k=>/^(authorization|forwarded|x-forwarded-.*|x-role|x-subject|x-issuer|x-tenant.*|x-timeax-.*)$/.test(k))){
   logDenied({lane:'team',action,reason:'request-headers'});return reply(403,{error:'denied'});}
  if(!store)return reply(503,{error:'closed'});
  const s=await resolveSession(request);role=s?.workspaceRole;
  const active=async()=>!request.signal.aborted&&s?.state==='verified'&&s.issuer===ISSUER&&s.emailConfirmed===true&&s.isAnonymous===false&&s.expiresAt>now()&&typeof s.isActive==='function'&&await s.isActive()===true;
  if(!await active())return reply(s?.state==='unavailable'?503:401,{error:'login'});
  if(action==='worker-absence-page'&&(s.workspaceRole!=='agency_admin'||!id(s.workspaceMembershipId))){logDenied({lane:'team',action,role,reason:'role'});return reply(403,{error:'denied'});}
  if(action==='home'&&s.workspaceRole&&!['worker','agency_admin'].includes(s.workspaceRole)){logDenied({lane:'team',action,role,reason:'role'});return reply(403,{error:'denied'});}
  let b=action==='home'?{month}:{},token;
  if(write){
   if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')??'')||request.headers.has('content-encoding')||!request.body)return reply(400,{error:'invalid'});
   const reader=request.body.getReader();let timer,parts=[],size=0;
   try{const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error()),2500)});
    for(;;){const r=await Promise.race([reader.read(),timeout]);if(r.done)break;size+=r.value.length;if(size>16384)return reply(400,{error:'invalid'});parts.push(r.value)}
    b=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(parts)));
   }finally{clearTimeout(timer);void reader.cancel().catch(()=>{})}
   const fields={
    'worker-absence-page':['workerId','siteId','before'],read:['id'],message:['operationId','siteId','recipients','payload'],absence:['operationId','siteId','recipients','payload'],'set-absence-routing':['mode'],
    schedule:['operationId','siteId','recipients','payload'],'schedule-range':['operationId','siteId','recipients','payload'],'update-plan':['operationId','id','revision','payload'],
    cancel:['operationId','id','revision'],'save-template':['operationId','id','revision','name','data'],
    'delete-template':['operationId','id','revision'],'invite-accountant':['operationId','email'],
    'revoke-accountant':['operationId','id'],'accept-accountant':['operationId','code']
   }[action];
   if(!exact(b,fields)||!['read','set-absence-routing','worker-absence-page'].includes(action)&&!id(b.operationId)||b.id!==undefined&&b.id!==null&&!id(b.id)
    ||b.revision!==undefined&&b.revision!==null&&(!Number.isSafeInteger(b.revision)||b.revision<1))return reply(400,{error:'invalid'});
   if(action==='worker-absence-page'&&!validWorkerAbsencePageInput(b))return reply(400,{error:'invalid'});
   if(['message','absence','schedule'].includes(action)&&b.siteId!==null&&!id(b.siteId))return reply(400,{error:'invalid'});
   if(b.recipients&&(!Array.isArray(b.recipients)||b.recipients.length<1||b.recipients.length>100||!b.recipients.every(id)))return reply(400,{error:'invalid'});
   if(action==='set-absence-routing'&&!['leader','agency'].includes(b.mode))return reply(400,{error:'invalid'});
   if(action==='absence'){
    if(!Array.isArray(b.recipients)||new Set(b.recipients).size!==b.recipients.length)return reply(400,{error:'invalid'});
    b.recipients.sort();
   }
   if(action==='schedule-range'){
    const rows=expandScheduleRange({...b,organizationId:org});if(!rows)return reply(400,{error:'invalid'});
    const role=s.workspaceRole??(await store.invoke(s,'context',{organizationId:org}))?.role;
    // Each date still runs the exact existing schedule RPC with its role,
    // owned worksite, effective assignment, and recipient checks intact.
    if(!['team_leader','factory_admin'].includes(role)||!await active()){logDenied({lane:'team',action,role,reason:'role'});return reply(403,{error:'denied'});}
    const result=await store.invoke(s,action,rows);
    if(!await active())return reply(401,{error:'login'});
    if(!Array.isArray(result?.shifts)||result.shifts.length!==rows.length||result.shifts.some(x=>!id(x?.id)||!Number.isSafeInteger(x.revision)||x.revision<1||x.state!=='active'))return reply(503,{error:'unavailable'});
    return reply(200,{shifts:result.shifts});
   }
   if(action==='message'&&(!validTeamMessagePayload(b.payload)
    ||Object.hasOwn(b.payload,'replyTo')&&b.recipients?.length!==1))return reply(400,{error:'invalid'});
   if(action==='absence'||action==='update-plan'&&Object.hasOwn(b.payload??{},'dateFrom')){
    const keys=['dateFrom','dateTo'],withComment=Object.hasOwn(b.payload??{},'comment');
    if(!exact(b.payload,withComment?[...keys,'comment']:keys)||action==='absence'&&b.siteId!==null&&!id(b.siteId)
     ||withComment&&!text(b.payload.comment,500))return reply(400,{error:'invalid'});
    if(withComment)b.payload.comment=b.payload.comment.trim();
    const days=(parseDay(b.payload.dateTo)-parseDay(b.payload.dateFrom))/86_400_000;
    if(!Number.isInteger(days)||days<0||days>90)return reply(400,{error:'invalid'});
   }
   if(action==='schedule'||action==='update-plan'&&!Object.hasOwn(b.payload??{},'dateFrom')){
    if(!exact(b.payload,['localDate','startTime','endTime']))return reply(400,{error:'invalid'});
    const normalized=normalizeTimecard({...b.payload,worksiteId:b.siteId??b.id,operationId:b.operationId,breakStatus:'not-taken',breakMinutes:0,breakTreatment:'unpaid',comment:''});
    if(!normalized)return reply(400,{error:'invalid'});
    b.payload=action==='schedule'?{...normalized.data,planBatchId:b.operationId}:normalized.data;
   }
   if(action==='save-template'){
    if(!text(b.name,80)||!exact(b.data,['startTime','endTime','breakMinutes','breakTreatment'])
     ||![b.data.startTime,b.data.endTime].every(x=>typeof x==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x))
     ||b.data.startTime===b.data.endTime||!Number.isInteger(b.data.breakMinutes)||b.data.breakMinutes<0||b.data.breakMinutes>720
     ||!['paid','unpaid'].includes(b.data.breakTreatment)||((b.id===null)!==(b.revision===null)))return reply(400,{error:'invalid'});
   }
   if(action==='invite-accountant'){
    if(!text(b.email,254)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)||typeof inviteKey!=='string'||inviteKey.length<32)return reply(400,{error:'invalid'});
    token=createHmac('sha256',Buffer.from(inviteKey,'base64url')).update('team-accountant/'+s.issuer+'/'+s.subject+'/'+org+'/'+b.operationId).digest('hex');
    b={...b,email:b.email.trim().toLowerCase(),tokenHash:hash(token)};
   }
   if(action==='accept-accountant'){
    if(typeof b.code!=='string'||!/^[a-f0-9]{64}$/.test(b.code))return reply(400,{error:'invalid'});
    b={operationId:b.operationId,tokenHash:hash(b.code)};
   }
  }
  let value;
  try{value=await store.invoke(s,action,{...b,...(org?{organizationId:org}:{})});}
  catch(error){
   // App-first rollout only: exact old Team RPC messages for unsupported action.
   // Fallback uses the same scoped full-context read and returns no payloads.
   const unsupported=error?.code==='22023'&&error.message==='Operation required'||error?.code==='42501'&&(error.message==='Factory communication only'&&s.workspaceRole==='factory_admin'||action==='home'&&['worker','agency_admin'].includes(s.workspaceRole));
   if(action==='worker-absence-page'&&error?.code==='22023'&&error.message==='Operation required'&&await active()){
    value=projectLegacyWorkerAbsencePage(await store.invoke(s,'context',{organizationId:org}),org,s,b);
   }else{
    if(!['badge','home'].includes(action)||!unsupported||!await active())throw error;
    const full=await store.invoke(s,'context',{organizationId:org});
    if(!Array.isArray(full?.entries))return reply(503,{error:'unavailable'});
    value=action==='home'?full:{...full,keys:full.entries.filter(e=>!e.outgoing&&!e.read).map(e=>(e.kind==='message'?'team-message-':'team-notice-')+e.id)};
   }
  }
  if(action==='worker-absence-page'){value=validateWorkerAbsencePage(value,org,s,b);if(!value)return reply(503,{error:'unavailable'});}
  if(action==='badge'){value=validatedTeamBadge(value,org,s);if(!value)return reply(503,{error:'unavailable'});}
  if(action==='context'){
   const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now()));
   value=capTeamContextEntries(value,today);
  }
  if(action==='home'){
   value=projectTeamHome(value,org,month);
   if(!value||!validatedTeamBadge(value.badge,org,s))return reply(503,{error:'unavailable'});
  }

  if(!await active())return reply(401,{error:'login'});
  return write?reply(200,token?{...value,code:token}:value):privateReadResponse(request,s,value,{'Cache-Control':'no-store, private',Vary:'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
 }catch(e){if(e?.code==='42501')logDenied({lane:'team',action,role,reason:'rpc-denied',code:e.code,message:String(e?.message??'')});return reply(e?.code==='42501'?403:e?.code==='22023'||e?.code?.startsWith('22')?400:e?.code==='23505'?409:503,{error:e?.code==='42501'?'denied':e?.code==='23505'?'conflict':'unavailable'})}};
}
