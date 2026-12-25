import {foremanNoticesResult} from './factory-foreman-notices.server.mjs';
import {workerNoticesResult} from './factory-worker-notices.server.mjs';
import {workerCalendarMonthTotals} from './worker-calendar-month.mjs';
import {staffShiftCancelInput,staffShiftCancelResult} from './staff-shift-cancel.mjs';
import {parseFactoryTeamQuery,projectFactoryTeamHours} from './factory-team-hours.server.mjs';
import {ISSUER} from './provider-adapters.mjs';
import {ownStaffAction,ownStaffActions,ownStaffReadAction,ownStaffAllowed,ownStaffInput,ownStaffResult} from './factory-own-staff.server.mjs';
import {agencySiteSheetAction,agencySiteSheetInput,agencySiteSheetResult} from './agency-site-sheets.server.mjs';
import {validWorkerShiftPageInput,validWorkerShiftPage} from './worker-shift-page.server.mjs';
import {factoryContextQuery,factoryReceiptHistoryQuery,factoryReceiptHistoryResult} from './factory-receipt-history.server.mjs';
import {assignedWorkerDraft,normalizeTimecard} from './timecards.server.mjs';
export const FACTORY_TIMECARDS_SQL='SELECT timeax_api.factory_timecards($1::text,$2::text,$3::text,$4::jsonb) AS value';
export function createFactoryTimecardsStore(lane){if(typeof lane?.query!=='function')throw Error('Timecards lane required');return {async invoke(actor,action,input){const r=await lane.query(FACTORY_TIMECARDS_SQL,[actor.issuer,actor.subject,action,JSON.stringify(input)]);if(r.rows?.length!==1||!r.rows[0].value)throw Error('Invalid result');return r.rows[0].value}}}
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const clean=x=>typeof x==='string'&&x.length>=2&&x.length<=500&&!/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(x);

const ownStaffHttpRoute=new RegExp('^/api/factory-timecards/([0-9a-f-]+)/('+ownStaffActions.join('|')+')(?:/([0-9a-f-]+))?$');
const reply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store, private',Vary:'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export function createFactoryTimecardsHandler({origin,resolveSession,store=null,now=Date.now,factoryOwnNfc=false}){
 if(new URL(origin).origin!==origin||!origin.startsWith('https://'))throw Error('HTTPS required');
 return async request=>{try{
  const u=new URL(request.url),m=u.pathname.match(/^\/api\/factory-timecards\/([0-9a-f-]+)\/(context|receipt-history|worker-shift-page|create|correct|worker-cancel|staff-cancel|worker-request-review|review-request-confirm|review-request-correct|review-request-reject|set-nfc-presence|presence-create|presence-confirm|presence-cancel|presence-restore|presence-correct|presence-observe|presence-select-nfc|presence-select-foreman|approve-receipt|return-receipt|agency-site-sheet-preview|agency-site-sheet-save|agency-site-sheet-list|agency-site-sheet-read|set-mode|propose-placement|approve-placement|revoke-placement|review|confirm|dispute|send|read|history)(?:\/([0-9a-f-]+))?$/)??u.pathname.match(ownStaffHttpRoute);
  if(u.origin!==origin||u.search.length>384||u.hash||!m||!id(m[1])||m[3]&&!id(m[3]))return reply(404,{error:'unavailable'});
  const [,organizationId,action,recordId]=m,readRecord=['read','agency-site-sheet-read'].includes(action)||ownStaffReadAction(action),write=!readRecord&&!['context','receipt-history'].includes(action);
  if(request.method!==(write?'POST':'GET')||(readRecord?!recordId:!!recordId))return reply(405,{error:'unavailable'});
  const isFactoryTeam=action==='context'&&(u.searchParams.has('teamAt')||u.searchParams.has('leader'));
  const workerMonth=action==='context'&&u.searchParams.has('workerMonth');
  const factoryTeam=isFactoryTeam?parseFactoryTeamQuery(u.searchParams):undefined;
  const query=action==='context'?(isFactoryTeam?(factoryTeam?{month:factoryTeam.month}:undefined):factoryContextQuery(u.searchParams)):action==='receipt-history'?factoryReceiptHistoryQuery(u.searchParams):u.search?undefined:{};
  if(!query)return reply(400,{error:'invalid'});
  const from=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
  if((write?from!==origin:from!==null&&from!==origin)||(site!==null&&site!=='same-origin')||[...request.headers.keys()].some(k=>/^(authorization|forwarded|x-forwarded-.*|x-role|x-subject|x-issuer|x-tenant.*|x-timeax-.*)$/.test(k)))return reply(403,{error:'denied'});
  if(!store)return reply(503,{error:'not-enabled'});
  const s=await resolveSession(request);
  const active=async()=>!request.signal.aborted&&s?.state==='verified'&&s.issuer===ISSUER&&typeof s.subject==='string'&&s.emailConfirmed===true&&s.isAnonymous===false&&s.expiresAt>now()&&typeof s.isActive==='function'&&await s.isActive()===true;
  if(!await active())return reply(s?.state==='unavailable'?503:401,{error:'login'});
  if(['worker-cancel','worker-request-review','worker-shift-page'].includes(action)&&(s.workspaceRole!=='worker'||!id(s.workspaceMembershipId)))return reply(403,{error:'denied'});
  if((['approve-receipt','return-receipt'].includes(action)||agencySiteSheetAction(action))&&s.workspaceRole&&s.workspaceRole!=='agency_admin')return reply(403,{error:'denied'});
  if(['presence-create','presence-observe','presence-select-nfc','presence-select-foreman'].includes(action)&&s.workspaceRole!=='team_leader')return reply(403,{error:'denied'});
  if(['review-request-confirm','review-request-correct','review-request-reject'].includes(action)&&s.workspaceRole!=='team_leader')return reply(403,{error:'denied'});
  if(s.workspaceRole==='factory_admin'&&!['context','approve-placement','revoke-placement'].includes(action)&&!ownStaffAction(action))return reply(403,{error:'denied'});
  if(action==='receipt-history'&&s.workspaceRole!==undefined&&!['agency_admin','team_leader'].includes(s.workspaceRole))return reply(403,{error:'denied'});
  if(factoryTeam&&(s.workspaceRole!=='factory_admin'||s.workspaceOrganizationKind!=='factory'||!id(s.workspaceMembershipId)))return reply(403,{error:'denied'});
  if(query.foremanNotices&&(s.workspaceRole!=='team_leader'||s.workspaceOrganizationKind!=='factory'||!id(s.workspaceMembershipId)))return reply(403,{error:'denied'});
  // The SQL bridge accepts agency workers only. A factory-owned worker must not
  // turn the intentional "Monthly report unavailable" denial into a legacy full read.
  if((query.workerNotices||workerMonth)&&(s.workspaceRole!=='worker'||s.workspaceOrganizationKind==='factory'||!id(s.workspaceMembershipId)))return reply(403,{error:'denied'});
  if(!workerMonth&&!factoryTeam&&action==='context'&&((query.month!==undefined&&s.workspaceRole!==undefined&&!['agency_admin','team_leader'].includes(s.workspaceRole))||
    query.archive!==undefined&&s.workspaceRole!=='team_leader'))return reply(403,{error:'denied'});
  if(ownStaffAction(action)&&(s.workspaceOrganizationKind!=='factory'||!id(s.workspaceMembershipId)||!ownStaffAllowed(s.workspaceRole,action,request.method)))return reply(403,{error:'denied'});
  if(action==='staff-cancel'&&!['agency_admin','team_leader'].includes(s.workspaceRole))return reply(403,{error:'denied'});
  let value=query;
  if(write){
   if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')??'')||request.headers.has('content-encoding')||!request.body)return reply(400,{error:'invalid'});
   const reader=request.body.getReader();let timer;
   try{let bytes=0,chunks=[];const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error()),2500)});
    for(;;){const r=await Promise.race([reader.read(),timeout]);if(r.done)break;bytes+=r.value.length;if(bytes>(action==='approve-receipt'?384000:agencySiteSheetAction(action)||ownStaffAction(action)?16384:8192))return reply(400,{error:'invalid'});chunks.push(r.value)}
    const body=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks)));
    if(action==='staff-cancel'){
     value=staffShiftCancelInput(body);if(!value)return reply(400,{error:'invalid'});
    }else if(ownStaffAction(action)){
     value=ownStaffInput(action,body,s.workspaceRole);
     if(!value)return reply(400,{error:'invalid'});
    }else if(agencySiteSheetAction(action)){
     if(!agencySiteSheetInput(action,body))return reply(400,{error:'invalid'});
     value=body;
    }else if(action==='return-receipt'){
     const reason=typeof body?.reason==='string'?body.reason.trim():'';
     if(!exact(body,['receiptId','reason'])||!id(body.receiptId)||!reason||Array.from(reason).length>500||/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(reason))return reply(400,{error:'invalid'});
     value={receiptId:body.receiptId,reason};
    }else if(action==='worker-shift-page'){
     if(!validWorkerShiftPageInput(body))return reply(400,{error:'invalid'});value=body;
    }else if(['create','presence-create','correct','presence-correct','presence-observe','review-request-correct'].includes(action)){
     if(action==='presence-correct'&&s.workspaceRole!=='team_leader')return reply(403,{error:'denied'});
     if(s.workspaceRole==='worker'){
      if(!id(s.workspaceMembershipId)||Object.hasOwn(body??{},'membershipId'))return reply(403,{error:'denied'});
      if(!body||typeof body!=='object'||Array.isArray(body))return reply(400,{error:'invalid'});
      const correction=action==='correct';
      const {id:shiftId,revision,reason,allowProvisional,...fields}=body;
      if(Object.hasOwn(body,'allowProvisional')&&(!correction||allowProvisional!==true))return reply(400,{error:'invalid'});
      const draft=assignedWorkerDraft(correction?fields:body,s);if(draft.unassigned)return reply(409,{error:'assignment-required'});
      const scoped=draft.value&&(correction?normalizeTimecard({...fields,worksiteId:draft.value.worksiteId,id:shiftId,revision,reason},true):draft.value);
      if(!scoped)return reply(400,{error:'invalid'});value={...scoped,membershipId:s.workspaceMembershipId,...(allowProvisional===true?{allowProvisional:true}:{})};
     }else{
      if(!id(body.membershipId))return reply(400,{error:'invalid'});
      const {membershipId,...rest}=body;
      const provisional=action==='review-request-correct'&&Object.hasOwn(rest,'allowProvisional');
      if(provisional&&rest.allowProvisional!==true)return reply(400,{error:'invalid'});
      const draft=provisional?Object.fromEntries(Object.entries(rest).filter(([name])=>name!=='allowProvisional')):rest;
      const normalized=normalizeTimecard(draft,!['create','presence-create'].includes(action));if(!normalized)return reply(400,{error:'invalid'});value={...normalized,membershipId,...(provisional?{allowProvisional:true}:{})};
     }
    }else{
     const fields={
      'set-mode':['worksiteId','operationId','revision','mode'],
      'set-nfc-presence':['worksiteId','operationId','enabled'],
      'approve-receipt':['id','confirmed',...(Object.hasOwn(body??{},'actualEnds')?['actualEnds']:[])],
      'presence-confirm':['worksiteId','operationId','id','revision'],
      'review-request-confirm':['worksiteId','operationId','id','revision','confirmed'],
      'review-request-reject':['worksiteId','operationId','id','revision','reason'],
      'presence-select-nfc':['worksiteId','operationId','id','revision'],
      'presence-select-foreman':['worksiteId','operationId','id','revision'],
      'presence-cancel':['worksiteId','operationId','id','revision','reason'],
      'presence-restore':['worksiteId','operationId','id','revision','reason'],
      'worker-cancel':['worksiteId','operationId','id','revision','confirmed'],
      'worker-request-review':['worksiteId','operationId','id','revision','reason'],
      'propose-placement':['worksiteId','operationId','membershipId','startsAt'],
      'approve-placement':['worksiteId','operationId','id','confirmed'],'revoke-placement':['worksiteId','operationId','id',...(Object.hasOwn(body??{},'confirmed')?['confirmed']:[])],
      'review':['worksiteId','operationId','id','revision',...(Object.hasOwn(body??{},'confirmed')?['confirmed']:[])],'confirm':['worksiteId','operationId','id','revision'],
      'dispute':['worksiteId','operationId','id','revision','note'],
      'send':['worksiteId','operationId','agencyId','dateFrom','dateTo','confirmed',...(Object.hasOwn(body??{},'expectedDigest')?['expectedDigest']:[]),...(Object.hasOwn(body??{},'workerIds')?['workerIds']:[])],
      'history':['worksiteId','id']
     }[action];
     if(!fields||!exact(body,fields))return reply(400,{error:'invalid'});
     if(action==='send'&&Object.hasOwn(body,'workerIds')&&(!Object.hasOwn(body,'expectedDigest')||!Array.isArray(body.workerIds)||body.workerIds.length<1||body.workerIds.length>100||body.workerIds.some(v=>!id(v))||new Set(body.workerIds).size!==body.workerIds.length))return reply(400,{error:'invalid'});
     if(action==='send'&&Object.hasOwn(body,'expectedDigest')&&(typeof body.expectedDigest!=='string'||!/^[a-f0-9]{64}$/.test(body.expectedDigest)))return reply(400,{error:'invalid'});
     if(action==='approve-receipt'&&Object.hasOwn(body,'actualEnds')){
      const x=body.actualEnds;if(!x||typeof x!=='object'||Array.isArray(x))return reply(400,{error:'invalid'});
      const endRows=Object.entries(x);
      if(endRows.length<1||endRows.length>5000||endRows.some(([key,val])=>!id(key)||typeof val!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00(?:\.000)?Z$/.test(val)||!Number.isFinite(Date.parse(val))))return reply(400,{error:'invalid'});
     }
     for(const key of fields){const v=body[key];if((key==='id'||key.endsWith('Id'))&&!id(v))return reply(400,{error:'invalid'});
      if(key==='revision'&&(!Number.isSafeInteger(v)||v<(action==='set-mode'?0:1)||v>999_999_999))return reply(400,{error:'invalid'});
      if(key==='enabled'&&typeof v!=='boolean')return reply(400,{error:'invalid'});
      if(key==='mode'&&!['self','attendance'].includes(v)||key==='confirmed'&&v!==true||(key==='note'||key==='reason')&&(typeof v!=='string'||!clean(v.trim())))return reply(400,{error:'invalid'});
      if(['dateFrom','dateTo'].includes(key)&&(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)))return reply(400,{error:'invalid'});
      if(key==='startsAt'&&(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(v)||!Number.isFinite(Date.parse(v))))return reply(400,{error:'invalid'});
     }value=body;
    }
   }finally{clearTimeout(timer);void reader.cancel().catch(()=>{})}
  }
  const actor={issuer:s.issuer,subject:s.subject};
  let result;
  try{result=await store.invoke(actor,action,{...value,organizationId,...(recordId?{id:recordId}:{})});}
  catch(error){
   // App-first rollout: only this exact old-RPC unsupported worker-month error,
   // with a fresh verified scope. Never retry a write or an access denial.
   if(query.foremanNotices&&error?.code==='22023'&&error.message==='Invalid context scope'&&await active()){
    // Old RPC rejects the extra key alongside archive:none; only this exact
    // unsupported-scope error permits the existing authorized context fallback.
    result=await store.invoke(actor,'context',{organizationId,archive:'none'});
   }else{
   if(!workerMonth||!query.month||s.workspaceRole!=='worker'||error?.code!=='42501'||error.message!=='Monthly report unavailable'||!await active())throw error;
   const older=await store.invoke(actor,'context',{organizationId});
   if(older?.role!=='worker'||older.organizationId!==organizationId||older.membershipId!==s.workspaceMembershipId||!Array.isArray(older.shifts)||!Array.isArray(older.archive)||older.archive.length)return reply(503,{error:'unavailable'});
   const {scopeMonth,archiveOmitted,...legacy}=older;result=legacy;
   }
  }
  if(!await active())return reply(401,{error:'login'});
  if(query.foremanNotices){const projected=foremanNoticesResult(result,organizationId,s.workspaceMembershipId);return projected?reply(200,projected):reply(503,{error:'unavailable'});}
  if(query.workerNotices){const projected=workerNoticesResult(result,organizationId,s.workspaceMembershipId);return projected?reply(200,projected):reply(503,{error:'unavailable'});}
  if(factoryTeam){
   const projected=projectFactoryTeamHours(result,organizationId,s.workspaceMembershipId,factoryTeam,now());
   return projected?reply(200,projected):reply(503,{error:'unavailable'});
  }
  if(action==='context'&&s.workspaceRole==='factory_admin'){
   if(result?.organizationId!==organizationId||result.role!=='factory_admin'||!id(result.membershipId)||result.membershipId!==s.workspaceMembershipId||!['sites','agencies','workers','assignments','placements'].every(k=>Array.isArray(result[k])))return reply(503,{error:'unavailable'});
   const {sites,agencies,workers,assignments,placements}=result;
   return reply(200,{organizationId,membershipId:result.membershipId,role:'factory_admin',sites,agencies,workers,assignments,placements,shifts:[],archive:[]});
  }
  if(action==='worker-shift-page'){
   if(!validWorkerShiftPage(result,organizationId,s.workspaceMembershipId,value.month))return reply(503,{error:'unavailable'});
   return reply(200,result);
  }
  if(ownStaffAction(action))return ownStaffResult(action,result,organizationId,value,s.workspaceRole,s.workspaceMembershipId,recordId)?reply(200,action==='own-staff-context'&&s.workspaceRole==='factory_admin'?{...result,factoryOwnNfc}:result):reply(503,{error:'unavailable'});
  if(agencySiteSheetAction(action))return agencySiteSheetResult(action,result,organizationId,value,recordId)?reply(200,result):reply(503,{error:'unavailable'});
  if(action==='return-receipt'){
   if(result?.ok!==true||result.receiptId!==value.receiptId||result.status!=='returned')return reply(503,{error:'unavailable'});
   return reply(200,{ok:true,receiptId:value.receiptId,status:'returned'});
  }
  if(action==='receipt-history'){
   const page=factoryReceiptHistoryResult(result,organizationId,s,query);
   return page?reply(200,page):reply(503,{error:'unavailable'});
  }
  if(action==='context'&&(query.month!==undefined||query.archive!==undefined)){
   const role=s.workspaceRole??'agency_admin';
   if(result?.organizationId!==organizationId||result?.role!==role||!id(result?.membershipId)||
    s.workspaceMembershipId!==undefined&&result.membershipId!==s.workspaceMembershipId||!Array.isArray(result.archive))
    return reply(503,{error:'unavailable'});
   // App-first deployment bridge for the exact old context shape. Never use it to page history.
   if(!Object.hasOwn(result,'scopeMonth')&&!Object.hasOwn(result,'archiveOmitted')){
    if(query.archive==='none')return reply(200,{...result,archive:[],archiveOmitted:true});
    const from=query.month+'-01',to=new Date(Date.UTC(+query.month.slice(0,4),+query.month.slice(5,7),0)).toISOString().slice(0,10);
    const archive=result.archive.filter(row=>row?.dateFrom<=to&&row?.dateTo>=from);
    const inMonth=row=>typeof row?.data?.localDate==='string'&&row.data.localDate.startsWith(query.month+'-');
    const projected={...result,archive,scopeMonth:query.month,
     ...(Array.isArray(result.shifts)&&{shifts:result.shifts.filter(inMonth)}),
     ...(Array.isArray(result.liveAgencyShifts)&&{liveAgencyShifts:result.liveAgencyShifts.filter(inMonth)})};
    if(workerMonth){const monthTotals=workerCalendarMonthTotals('factory',projected,query.month);return monthTotals?reply(200,{...projected,monthTotals}):reply(503,{error:'unavailable'});}
    return reply(200,projected);
   }
   if(query.month!==undefined&&result.scopeMonth!==query.month||
    query.archive!==undefined&&(result.archiveOmitted!==true||result.archive.length))
    return reply(503,{error:'unavailable'});
   if(workerMonth){const monthTotals=workerCalendarMonthTotals('factory',result,query.month);return monthTotals?reply(200,{...result,monthTotals}):reply(503,{error:'unavailable'});}
  }
  if(action==='revoke-placement'&&value.confirmed===true&&(result?.id!==value.id||result?.state!=='revoked'))return reply(503,{error:'unavailable'});
  if(action==='send'&&value.expectedDigest!==undefined){
   if(!id(result?.id)||result?.state!=='received'||!Number.isSafeInteger(result.rowsCount)||result.rowsCount<1)return reply(503,{error:'unavailable'});
   return reply(200,{id:result.id,state:'received',rowsCount:result.rowsCount});
  }
  if(action==='approve-receipt'&&(result?.id!==value.id||result?.state!=='approved'||typeof result.approvedAt!=='string'||!Number.isFinite(Date.parse(result.approvedAt))||value.actualEnds&&result.snapshot?.organizationId!==organizationId))return reply(503,{error:'unavailable'});
  if(action==='set-nfc-presence'&&result?.enabled!==value.enabled)return reply(503,{error:'unavailable'});
  if(action==='presence-observe'){
   if(result?.id!==value.id||result?.revision!==value.revision+1||!['needs-review','ready'].includes(result?.state)||result?.proposalPending!==true)return reply(503,{error:'unavailable'});
   return reply(200,{id:result.id,revision:result.revision,state:result.state,proposalPending:true});
  }
  if(['presence-select-nfc','presence-select-foreman'].includes(action)&&(result?.selectedSource!==(action==='presence-select-nfc'?'nfc':'foreman')||typeof result?.hoursChanged!=='boolean'))return reply(503,{error:'unavailable'});
  if(action==='presence-create'){
   if(!id(result?.id)||result?.revision!==1||result?.state!=='ready'||result?.tentative!==false)return reply(503,{error:'unavailable'});
   return reply(200,{id:result.id,revision:1,state:'ready',tentative:false});
  }
  if(action.startsWith('presence-')&&(result?.id!==value.id||result?.revision!==value.revision+1||result?.state!==(action==='presence-cancel'?'needs-review':'ready')))return reply(503,{error:'unavailable'});
  if(['review-request-confirm','review-request-correct','review-request-reject'].includes(action)){
   const expected=action==='review-request-confirm'?'ready':action==='review-request-correct'?result?.state==='ready'?'ready':result?.tentative===true?'needs-review':'needs-confirmation':result?.state;
   if(result?.id!==value.id||result?.revision!==value.revision+1||!['ready','needs-review','needs-confirmation'].includes(expected)||result?.state!==expected||
      action==='review-request-correct'&&(typeof result.tentative!=='boolean'||result.tentative&&(!value.allowProvisional||expected==='ready'))||
      action==='review-request-reject'&&(result.reviewRequestDeclined!==true||!['ready','needs-review'].includes(result.state)))return reply(503,{error:'unavailable'});
   return reply(200,{id:result.id,revision:result.revision,state:result.state,...(action==='review-request-correct'?{tentative:result.tentative}:action==='review-request-reject'?{reviewRequestDeclined:true}:{})});
  }
  if(action==='worker-request-review'){
   if(result?.id!==value.id||result?.revision!==value.revision+1||result?.state!=='needs-review')return reply(503,{error:'unavailable'});
   return reply(200,{id:result.id,revision:result.revision,state:'needs-review'});
  }
  if(action==='staff-cancel'){
   if(!staffShiftCancelResult(value,result))return reply(503,{error:'unavailable'});
   return reply(200,{id:result.id,revision:result.revision,cancelled:true});
  }
  if(action==='worker-cancel'){
   if(result?.id!==value.id||result?.revision!==value.revision+1||result?.cancelled!==true)return reply(503,{error:'unavailable'});
   return reply(200,{id:result.id,revision:result.revision,cancelled:true});
  }
  if(s.workspaceRole==='worker'&&['create','correct'].includes(action)){
   if(!id(result?.id)||!Number.isSafeInteger(result?.revision)||result.revision<1||result?.state!=='needs-review')return reply(503,{error:'unavailable'});
   if(action==='correct'&&(result.id!==value.id||result.revision!==value.revision+1))return reply(503,{error:'unavailable'});
   if(value.allowProvisional===true&&typeof result.tentative!=='boolean')return reply(503,{error:'unavailable'});
   return reply(200,{id:result.id,revision:result.revision,saved:true,...(value.allowProvisional===true?{tentative:result.tentative}:{})});
  }
  return reply(200,result);
 }catch(e){const code=e?.code;return reply(code==='42501'?403:code==='23505'||code==='P0001'||code==='P0002'?409:['22023','22007','22008','23514'].includes(code)?400:503,{error:code==='42501'&&e.message==='Shift outside assignment'?'outside-assignment-period':code==='42501'&&['Entry mode does not permit actor','Leader must select mode','NFC time entry is enabled'].includes(e.message)?'entry-mode':code==='P0002'&&e.message==='Choose the shift source'?'choose-source':code==='P0002'&&e.message==='Open NFC shift at this site'?'active-shift':code==='P0002'?'unresolved':code==='P0001'?'period-closed':code==='23505'?'conflict':code==='42501'?'denied':['22023','22007','22008','23514'].includes(code)?'invalid':'unavailable'})}};
}
