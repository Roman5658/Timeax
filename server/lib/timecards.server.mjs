import {workerCalendarMonthTotals} from './worker-calendar-month.mjs';
import {staffShiftCancelInput,staffShiftCancelResult} from './staff-shift-cancel.mjs';
import {ISSUER} from './provider-adapters.mjs';
import {shiftInput} from './timecards-input.mjs';
import {logDenied} from './denied-log.mjs';
export const TIMECARDS_SQL='SELECT timeax_api.timecards($1::text,$2::text,$3::text,$4::jsonb) AS value';
export function createTimecardsStore(lane){if(typeof lane?.query!=='function')throw Error('Timecards lane required');return {async invoke(actor,action,input){const r=await lane.query(TIMECARDS_SQL,[actor.issuer,actor.subject,action,JSON.stringify(input)]);if(r.rows?.length!==1||!r.rows[0].value)throw Error('Invalid result');return r.rows[0].value}}}
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const archiveDate=x=>{
  if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x)||x.startsWith('0000'))return false;
  const time=Date.parse(x);return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===x;
 };
 export const validArchiveListInput=v=>{
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['worksiteId','dateFrom','dateTo','beforeDate','beforeId'].includes(k)))return false;
  const has=k=>Object.hasOwn(v,k);
  return (!has('worksiteId')||id(v.worksiteId))&&has('dateFrom')===has('dateTo')
   &&(!has('dateFrom')||archiveDate(v.dateFrom)&&archiveDate(v.dateTo)&&v.dateFrom<=v.dateTo)
   &&has('beforeDate')===has('beforeId')&&(!has('beforeDate')||archiveDate(v.beforeDate)&&id(v.beforeId));
 };
const clean=x=>typeof x==='string'&&x.length>=2&&x.length<=500&&!/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(x);
const ownFields=['operationId','localDate','startTime','endTime','breakStatus','breakMinutes','breakTreatment','comment'];
export function assignedWorkerDraft(body,session){
 const explicit=body!=null&&Object.hasOwn(body,'worksiteId');
 if(!exact(body,explicit?[...ownFields,'worksiteId']:ownFields))return {};
 if(explicit&&!id(body.worksiteId))return {};
 const sites=session.workspaceWorksites;
 if(!Array.isArray(sites)||(!explicit&&sites.length!==1))return {unassigned:true};
 const site=explicit?body.worksiteId:sites[0];
 if(!id(site)||!sites.includes(site))return {unassigned:true};
 const value=normalizeTimecard({...body,worksiteId:site});
 return {value};
}
export function normalizeTimecard(input,correction=false){
 const keys=['worksiteId','operationId','localDate','startTime','endTime','breakStatus','breakMinutes','breakTreatment','comment',...(correction?['id','revision','reason']:[])];
 if(!exact(input,keys)||!id(input.worksiteId)||!id(input.operationId)||correction&&(!id(input.id)||!Number.isInteger(input.revision)||input.revision<1||!clean(input.reason)))return;
 const {worksiteId,operationId,id:shiftId,revision,reason,...draft}=input;
 const normalized=shiftInput({...draft,employmentId:worksiteId,submissionId:operationId});if(!normalized)return;
 const {employmentId,submissionId,...data}=normalized;
 return {worksiteId,operationId,data:{...data,timeZone:'Europe/Warsaw'},...(correction?{id:shiftId,revision,reason:reason.trim()}:{})};
}
const reply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store, private',Vary:'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export function createTimecardsHandler({origin,resolveSession,store=null,now=Date.now,issuedArchiveAmountsEnabled=false}){
 if(new URL(origin).origin!==origin||!origin.startsWith('https://'))throw Error('HTTPS required');
 return async request=>{let action,role;const denied=reason=>{logDenied({lane:'timecards',action,role,reason});return reply(403,{error:'denied'})};try{
  const u=new URL(request.url),m=u.pathname.match(/^\/api\/timecards\/([0-9a-f-]+)\/(context|context-live|archive-list|create|correct|worker-correct|worker-cancel|staff-cancel|archive|read|history|backdated-list|backdated-read|earlier-list|earlier-approve|earlier-reject|earlier-edit|earlier-accept|earlier-dispute)(?:\/([0-9a-f-]+))?$/);
  if(u.origin!==origin||u.search.length>32||u.hash||!m||!id(m[1])||m[3]&&!id(m[3]))return reply(404,{error:'unavailable'});
  const organizationId=m[1],recordId=m[3];action=m[2];const hasBody=action==='archive-list'||['create','correct','worker-correct','worker-cancel','staff-cancel','archive','backdated-read','earlier-approve','earlier-reject','earlier-edit','earlier-accept','earlier-dispute'].includes(action);
  const month=u.searchParams.get('month');
  if(u.search&&(action!=='context-live'||u.searchParams.size!==1||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month??'')))return reply(400,{error:'invalid'});
  if(request.method!==(hasBody?'POST':'GET')||(['read','history'].includes(action)?!recordId:!!recordId))return reply(405,{error:'unavailable'});
  const from=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
  if((hasBody?from!==origin:from!==null&&from!==origin)||(site!==null&&site!=='same-origin')||[...request.headers.keys()].some(k=>/^(authorization|forwarded|x-forwarded-.*|x-role|x-subject|x-issuer|x-tenant.*|x-timeax-.*)$/.test(k)))return denied('request-headers');
  if(!store)return reply(503,{error:'not-enabled'});
  const s=await resolveSession(request);role=s?.workspaceRole;
  const active=async()=>!request.signal.aborted&&s?.state==='verified'&&s.issuer===ISSUER&&typeof s.subject==='string'&&s.emailConfirmed===true&&s.isAnonymous===false&&s.expiresAt>now()&&typeof s.isActive==='function'&&await s.isActive()===true;
  if(!await active())return reply(s?.state==='unavailable'?503:401,{error:'login'});
  if(s.workspaceRole==='worker'&&/^(backdated|earlier)-/.test(action)&&!['earlier-accept','earlier-dispute'].includes(action))return denied('role');
  if(s.workspaceRole&&s.workspaceRole!=='agency_admin'&&action==='archive-list')return denied('role');
  if(action==='staff-cancel'&&s.workspaceRole!=='agency_admin')return denied('role');
  let value=month?{month}:{};
  if(hasBody){
   if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')??'')||request.headers.has('content-encoding')||!request.body)return reply(400,{error:'invalid'});
   const reader=request.body.getReader();let timer;
   try{let bytes=0,chunks=[];const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error()),2500)});
    for(;;){const r=await Promise.race([reader.read(),timeout]);if(r.done)break;bytes+=r.value.length;if(bytes>8192)return reply(400,{error:'invalid'});chunks.push(r.value)}
    const body=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks)));
    if(action==='archive-list'){
     if(!validArchiveListInput(body))return reply(400,{error:'invalid'});
     value=body;
    }else if(action==='backdated-read'){
     if(!exact(body,['id','source'])||!id(body.id)||!['internal','factory'].includes(body.source))return reply(400,{error:'invalid'});
     value=body;
    }else if(['earlier-approve','earlier-reject'].includes(action)){
     if(!exact(body,['id'])||!id(body.id))return reply(400,{error:'invalid'});
     value=body;
    }else if(['earlier-edit','earlier-accept','earlier-dispute'].includes(action)){
     const workerAction=action!=='earlier-edit';
     if((s.workspaceRole==='worker')!==workerAction)return denied('role');
     const fields=action==='earlier-edit'?['id','proposalRevision','reviewComment','draft']:action==='earlier-dispute'?['id','proposalRevision','disputeComment']:['id','proposalRevision'];
     if(!exact(body,fields)||!id(body.id)||!Number.isSafeInteger(body.proposalRevision)||body.proposalRevision<(workerAction?1:0))return reply(400,{error:'invalid'});
     if(action==='earlier-edit'){
      if(!clean(body.reviewComment)||!exact(body.draft,ownFields))return reply(400,{error:'invalid'});
      const draft=normalizeTimecard({...body.draft,worksiteId:organizationId});
      if(!draft)return reply(400,{error:'invalid'});
      value={id:body.id,proposalRevision:body.proposalRevision,reviewComment:body.reviewComment.trim(),data:draft.data};
     }else{
      if(action==='earlier-dispute'&&!clean(body.disputeComment))return reply(400,{error:'invalid'});
      value=body;
     }
    }else if(action==='archive'){
     if(!exact(body,['worksiteId','dateFrom','dateTo','confirmed'])||!id(body.worksiteId)||body.confirmed!==true||![body.dateFrom,body.dateTo].every(d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)))return reply(400,{error:'invalid'});
     value=body;
    }else if(action==='staff-cancel'){
     value=staffShiftCancelInput(body);if(!value)return reply(400,{error:'invalid'});
    }else if(action==='worker-cancel'){
     if(s.workspaceRole!=='worker')return denied('role');
     if(!exact(body,['id','revision','worksiteId','operationId','confirmed'])||!id(body.id)||!id(body.worksiteId)
      ||!id(body.operationId)||!Number.isSafeInteger(body.revision)||body.revision<1||body.revision>999_999_999||body.confirmed!==true)
      return reply(400,{error:'invalid'});
     value=body;
    }else if(action==='worker-correct'){
     if(s.workspaceRole!=='worker')return denied('role');
     if(!exact(body,[...ownFields,'id','revision','worksiteId']))return reply(400,{error:'invalid'});
     value=normalizeTimecard({...body,reason:'worker corrected hours'},true);
     if(!value)return reply(400,{error:'invalid'});
    }else if(s.workspaceRole==='worker'){
     if(action!=='create')return denied('role');
     const draft=assignedWorkerDraft(body,s);if(draft.unassigned)return reply(409,{error:'assignment-required'});
     if(!draft.value)return reply(400,{error:'invalid'});value=draft.value;
    }else{value=normalizeTimecard(body,action==='correct');if(!value)return reply(400,{error:'invalid'});}
   }finally{clearTimeout(timer);void reader.cancel().catch(()=>{})}
  }
  const actor={issuer:s.issuer,subject:s.subject};
  if(s.workspaceRole==='worker'&&action==='create'){
   // Fail closed if a previous DB version is still serving this route. The
   // new RPC checks the same mode again under lock when saving.
   const context=await store.invoke(actor,'context',{organizationId});
   if(context?.organizationId!==organizationId||context?.membershipId!==s.workspaceMembershipId||context.role!=='worker'
    ||!Array.isArray(context.worksites)||!context.worksites.some(w=>w?.id===value.worksiteId&&w?.manualEntry===true)||!await active())
     return denied('assignment-context');
  }
  let result;
  try {
   result=await store.invoke(actor,action,{...value,organizationId,...(recordId?{id:recordId}:{})});
  } catch(e) {
   // Short rollout bridge: only the exact old SQL's unsupported action errors.
   const priorLive=action==='context-live'&&((e?.code==='22023'&&e.message==='Unknown action')
    ||(e?.code==='42501'&&e.message==='Agency administrator required'&&['worker','agency_admin'].includes(s.workspaceRole)));
   if(priorLive&&await active()){
    const older=await store.invoke(actor,'context',{organizationId});
    if(older?.organizationId!==organizationId||!id(older.membershipId)||!['agency_admin','worker'].includes(older.role)
     ||s.workspaceRole&&older.role!==s.workspaceRole||s.workspaceMembershipId&&older.membershipId!==s.workspaceMembershipId
     ||!Array.isArray(older.archive)||!await active())return reply(503,{error:'unavailable'});
    result={...older,archive:[],archiveSites:[],archivePageEnabled:false};
   }else{
   // Translate only the known assignment guard after a verified worker create.
   // Other permission errors stay generic; no database diagnostics are sent.
   if(s.workspaceRole==='worker'&&action==='create'&&e?.code==='42501'&&e.message==='Active assignment required'&&await active())
    return reply(409,{error:'outside-assignment-period'});
   throw e;
   }
  }
  if(!await active())return reply(401,{error:'login'});
  if(month){
   if(result?.organizationId!==organizationId||!id(result.membershipId)||!['agency_admin','worker'].includes(result.role)
      ||s.workspaceRole&&result.role!==s.workspaceRole||s.workspaceMembershipId&&result.membershipId!==s.workspaceMembershipId
      ||!Array.isArray(result.shifts)||result.reviewRequests!==undefined&&!Array.isArray(result.reviewRequests)
      ||result.scopeMonth!=null&&result.scopeMonth!==month)return reply(503,{error:'unavailable'});
   const shifts=result.shifts.filter(row=>row?.data?.localDate?.startsWith(month+'-'));
   const reviews=(result.reviewRequests??[]).filter(row=>row?.day?.startsWith(month+'-'));
   if(result.scopeMonth===month&&(shifts.length!==result.shifts.length||reviews.length!==(result.reviewRequests??[]).length))return reply(503,{error:'unavailable'});
   result={...result,scopeMonth:month,shifts,reviewRequests:reviews};
   if(result.role==='worker'){const monthTotals=workerCalendarMonthTotals('internal',result,month);if(!monthTotals)return reply(503,{error:'unavailable'});result={...result,monthTotals};}
  }
  if(action==='archive-list'){
   if(result?.organizationId!==organizationId||!id(result.membershipId)
    ||s.workspaceMembershipId&&result.membershipId!==s.workspaceMembershipId
    ||!Array.isArray(result.items)||result.items.length>10
    ||result.items.some(row=>!exact(row,['id','worksiteId','worksiteName','dateFrom','dateTo','createdAt','paidMinutes'])))
    return reply(503,{error:'unavailable'});
  }
  if(action==='staff-cancel'){
   if(!staffShiftCancelResult(value,result))return reply(503,{error:'unavailable'});
   return reply(200,{id:result.id,revision:result.revision,cancelled:true});
  }
  if(action==='worker-cancel'&&(result?.id!==value.id||result?.revision!==value.revision+1||result?.cancelled!==true))return reply(503,{error:'unavailable'});
  if(action==='worker-correct'){
   if(id(result?.id)&&result.state==='pending'&&result.targetShiftId===value.id)return reply(202,result);
   if(result?.id!==value.id||result?.saved!==true||result.revision!==value.revision+1)return reply(503,{error:'unavailable'});
  }
  if(s.workspaceRole==='worker'&&action==='create'&&id(result?.id)&&result.state==='pending')return reply(202,{id:result.id,state:'pending'});
  if(s.workspaceRole==='worker'&&action==='create'&&(!id(result?.id)||!Number.isSafeInteger(result?.revision)||result.revision<1||result?.saved!==true))return reply(503,{error:'unavailable'});
  if(issuedArchiveAmountsEnabled&&action==='context-live'&&s.workspaceRole==='agency_admin'
    &&result?.role==='agency_admin'&&result.organizationId===organizationId&&result.membershipId===s.workspaceMembershipId)
   return reply(200,{...result,issuedArchiveAmountsEnabled:true});
  return reply(200,result);
 }catch(e){const code=e?.code;if(code==='42501')logDenied({lane:'timecards',action,role,reason:'rpc-denied',code,message:String(e?.message??'')});return reply(code==='42501'?403:['23505','P0001','P0002'].includes(code)?409:['22023','22007','22008','23514'].includes(code)?400:503,{error:code==='P0002'?'unresolved':code==='P0001'?'period-closed':code==='23505'?'conflict':code==='42501'?'denied':['22023','22007','22008','23514'].includes(code)?'invalid':'unavailable'})}};
}
