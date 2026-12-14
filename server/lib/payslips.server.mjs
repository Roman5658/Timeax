import {ISSUER} from './provider-adapters.mjs';
export const PAYSLIPS_SQL='SELECT timeax_api.payslips($1::text,$2::text,$3::text,$4::jsonb) AS value';
export function createPayslipsStore(lane){if(typeof lane?.query!=='function')throw Error('Payslip lane required');return {async invoke(actor,action,input){const r=await lane.query(PAYSLIPS_SQL,[actor.issuer,actor.subject,action,JSON.stringify(input)]);if(r.rows?.length!==1||!r.rows[0].value)throw Error('Invalid result');return r.rows[0].value}}}
const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
const publicationCursor=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z~[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const clean=x=>typeof x==='string'&&x.length>=2&&x.length<=500&&!/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(x);

const cash=v=>Number.isSafeInteger(v)&&v>=0&&v<=1000000000;
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v));
const periodDate=x=>typeof x==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
function validDatedValues(x){
 return exact(x,['mode','amountCents','knownNetCents','deductions','note','ratePeriods'])&&x.amountCents===null&&x.knownNetCents===null&&
  Array.isArray(x.ratePeriods)&&x.ratePeriods.length>=1&&x.ratePeriods.length<=31&&x.ratePeriods.every((r,i)=>
   exact(r,['effectiveOn','cents'])&&periodDate(r.effectiveOn)&&cash(r.cents)&&r.cents>0&&r.cents<=1000000&&
   (i===0||x.ratePeriods[i-1].effectiveOn<r.effectiveOn));
}
const staffHistoryAction='staff-publication-history',staffPeriodAction='staff-publication-period';
const issuedArchiveAction='issued-archive-amounts';
const byKind=x=>x==='internal'||x==='factory';
const staffScope=(r,organizationId,session)=>r?.organizationId===organizationId&&id(r.membershipId)&&
 (r.role==='agency_admin'||r.role==='accountant')&&(!session.workspaceRole||session.workspaceRole===r.role)&&
 (!session.workspaceMembershipId||session.workspaceMembershipId===r.membershipId);
const validHistoryItem=v=>id(v?.id)&&id(v.workerKey)&&typeof v.issuedAt==='string'&&Number.isFinite(Date.parse(v.issuedAt))&&
 typeof v.siteName==='string'&&v.siteName.length<=250&&date(v.dateFrom)&&date(v.dateTo)&&v.dateFrom<=v.dateTo&&
 Number.isSafeInteger(v.paidMinutes)&&v.paidMinutes>0&&cash(v.netCents);
export function validCanonicalPayslipInput(a,v){
 if(a===issuedArchiveAction)return exact(v,['sourceId'])&&id(v.sourceId);
 if(a===staffHistoryAction)return exact(v,[])||exact(v,['before'])&&typeof v.before==='string'&&publicationCursor.test(v.before);
 if(a===staffPeriodAction)return exact(v,['kind','sourceId','exactSource'])&&byKind(v.kind)&&id(v.sourceId)&&typeof v.exactSource==='boolean';
 const fields={settings:['operationId','revision','enabled','autoDraft'],group:['operationId','name'],'group-member':['operationId','memberId','groupId','effectiveOn'],rate:['operationId','memberId','groupId','effectiveOn','basis','cents'],create:['operationId','kind','sourceId','memberId'],assign:['operationId','id','revision','accountantId'],save:['operationId','id','revision','values'],'delete-draft':['operationId','id','revision'],issue:['operationId','id','revision','confirmed']}[a];
 if(!fields||!exact(v,fields)||!id(v.operationId))return false;
 if('revision' in v&&(!Number.isSafeInteger(v.revision)||v.revision<(a==='settings'?0:1)))return false;
 if('id' in v&&!id(v.id))return false;
 if(a==='settings')return typeof v.enabled==='boolean'&&typeof v.autoDraft==='boolean';
 if(a==='group')return clean(v.name)&&v.name.trim().length<=80;
 if(a==='group-member')return id(v.memberId)&&id(v.groupId)&&date(v.effectiveOn);
 if(a==='rate')return (id(v.memberId)&&v.groupId===null||v.memberId===null&&id(v.groupId))&&date(v.effectiveOn)&&['gross','net'].includes(v.basis)&&cash(v.cents)&&v.cents<=1000000;
 if(a==='create')return ['internal','factory'].includes(v.kind)&&id(v.sourceId)&&id(v.memberId);
 if(a==='assign')return v.accountantId===null||id(v.accountantId);
 if(a==='delete-draft')return true;
 if(a==='issue')return v.confirmed===true;
 const x=v.values;return (x?.mode==='gross-periods'?validDatedValues(x):exact(x,['mode','amountCents','knownNetCents','deductions','note'])&&['saved-rates','gross-rate','gross-total','net-total'].includes(x.mode)&&(x.mode==='saved-rates'?x.amountCents===null:cash(x.amountCents))&&(x.mode!=='gross-rate'||x.amountCents<=1000000)&&(x.knownNetCents===null||cash(x.knownNetCents)))&&Array.isArray(x.deductions)&&x.deductions.length<=20&&x.deductions.every(d=>exact(d,['name','cents'])&&clean(d.name)&&d.name.trim().length<=80&&cash(d.cents))&&clean(x.note);
}
const factoryIssueErrors=new Map([
 ['Use the monthly factory payroll source','factory-use-month'],
 ['Monthly factory hours changed','factory-hours-changed'],
 ['Monthly factory timesheet not ready','factory-timesheet-not-ready'],
 ['A monthly factory shift has not ended','factory-shift-open'],
 ['Some monthly factory shifts have not been sent','factory-awaiting-foreman'],
 ['Some monthly factory deliveries have not been approved','factory-awaiting-agency'],
 ['Factory payroll already issued for this month; correction required','factory-already-issued']
]);
const reply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store, private',Vary:'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export function createPayslipsHandler({origin,resolveSession,store=null,now=Date.now,accountantLinkSession,issuedArchiveStore}){
 if(new URL(origin).origin!==origin||!origin.startsWith('https://'))throw Error('HTTPS required');
 return async request=>{let requestedAction;try{
  const u=new URL(request.url),m=u.pathname.match(/^\/api\/payslips\/([0-9a-f-]+)\/(context|settings|group|group-member|rate|create|assign|save|delete-draft|issue|staff-publication-history|staff-publication-period|issued-archive-amounts|read)(?:\/([0-9a-f-]+))?$/);
  if(u.origin!==origin||u.hash||!m||!id(m[1])||m[3]&&!id(m[3]))return reply(404,{error:'unavailable'});
  const [,organizationId,action,recordId]=m,write=!['context','read'].includes(action);
  if(request.method!==(write?'POST':'GET')||(action==='read'?!recordId:!!recordId))return reply(405,{error:'unavailable'});
  const search=[...u.searchParams.entries()];
  if(u.search&&(action!=='context'||search.length!==1||search[0][0]!=='workerPublicationPage'
    ||!publicationCursor.test(search[0][1])))return reply(404,{error:'unavailable'});
  requestedAction=action;
  const from=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
  if((write?from!==origin:from!==null&&from!==origin)||(site!==null&&site!=='same-origin')||[...request.headers.keys()].some(k=>/^(authorization|forwarded|x-forwarded-.*|x-role|x-subject|x-issuer|x-tenant.*|x-timeax-.*)$/.test(k)))return reply(403,{error:'denied'});
  if(!(action===issuedArchiveAction?issuedArchiveStore:store))return reply(503,{error:'not-enabled'});
  const s=await resolveSession(request);
  const link=accountantLinkSession&&s?.[accountantLinkSession]===true&&s.workspaceRole==='accountant'&&s.issuer==='timeax:accountant-link:v1';
  const active=async()=>!request.signal.aborted&&s?.state==='verified'&&(link||s.issuer===ISSUER&&s.emailConfirmed===true)&&typeof s.subject==='string'&&s.isAnonymous===false&&s.expiresAt>now()&&typeof s.isActive==='function'&&await s.isActive()===true;
  if(!await active())return reply(s?.state==='unavailable'?503:401,{error:'login'});
  if(accountantLinkSession&&(!link||!['context','read','save','issue',staffHistoryAction].includes(action)))return reply(403,{error:'denied'});
  if(action==='delete-draft'&&(s.workspaceRole==='worker'||s.workspaceRole==='accountant'))return reply(403,{error:'denied'});
  if(search.length&&s.workspaceRole!=='worker')return reply(403,{error:'denied'});
  if(action===issuedArchiveAction&&(s.workspaceRole!=='agency_admin'||!id(s.workspaceMembershipId)))return reply(403,{error:'denied'});
  const staffRead=action===staffHistoryAction||action===staffPeriodAction;
  if(staffRead&&s.workspaceRole==='worker'||action===staffPeriodAction&&s.workspaceRole==='accountant')return reply(403,{error:'denied'});
  let value=action==='context'?(s.workspaceRole==='worker'?{workerPublicationPage:search[0]?.[1]??'first'}:{staffArchive:true}):{};
  if(write){
   if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')??'')||request.headers.has('content-encoding')||!request.body)return reply(400,{error:'invalid'});
   const reader=request.body.getReader();let timer;
   try{let bytes=0,chunks=[];const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error()),2500)});
    for(;;){const r=await Promise.race([reader.read(),timeout]);if(r.done)break;bytes+=r.value.length;if(bytes>8192)return reply(400,{error:'invalid'});chunks.push(r.value)}
    const body=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks)));
    if(!validCanonicalPayslipInput(action,body))return reply(400,{error:'invalid'});value=body;
   }finally{clearTimeout(timer);void reader.cancel().catch(()=>{})}
  }
  if(action===issuedArchiveAction){
   const r=await issuedArchiveStore.read({issuer:s.issuer,subject:s.subject},organizationId,value.sourceId);
   if(!await active())return reply(401,{error:'login'});
   if(!exact(r,['organizationId','membershipId','role','sourceId','kind','siteId','dateFrom','dateTo','amounts'])
    ||!staffScope(r,organizationId,s)||r.role!=='agency_admin'||r.sourceId!==value.sourceId||r.kind!=='internal'||!id(r.siteId)
    ||!periodDate(r.dateFrom)||!periodDate(r.dateTo)||r.dateFrom>r.dateTo
    ||!Array.isArray(r.amounts)||r.amounts.length>10000||!r.amounts.every(x=>exact(x,['workerKey','grossCents','netCents'])
     &&id(x.workerKey)&&cash(x.grossCents)&&cash(x.netCents)&&x.grossCents>=x.netCents)
    ||new Set(r.amounts.map(x=>x.workerKey)).size!==r.amounts.length)return reply(503,{error:'unavailable'});
   return reply(200,r);
  }
  const result=await store.invoke({issuer:s.issuer,subject:s.subject},action,{...value,organizationId,...(recordId?{id:recordId}:{})});
  if(!await active())return reply(401,{error:'login'});
  if(link&&action==='context'&&(result?.role!=='accountant'||result.organizationId!==organizationId||result.membershipId!==s.workspaceMembershipId||!Array.isArray(result.drafts)||result.drafts.some(d=>d.assignee_id!==s.workspaceMembershipId||d.agency_id!==organizationId)))return reply(503,{error:'unavailable'});
  if(action==='delete-draft'&&(!exact(result,['id','deleted'])||result.id!==value.id||result.deleted!==true))return reply(503,{error:'unavailable'});
  if(s.workspaceRole==='worker'){
   const own=publication=>id(publication?.id)&&publication?.document?.source?.workerKey===s.workspaceMembershipId&&
    publication.document.source.agencyId===organizationId;
   if(action==='read'?(result?.id!==recordId||!own(result)):
    action!=='context'||result?.organizationId!==organizationId||result?.membershipId!==s.workspaceMembershipId||
    result?.role!=='worker'||result?.settings!==null||!Array.isArray(result.published)||!result.published.every(own)||
    result.published.length>10||new Set(result.published.map(p=>p.id)).size!==result.published.length||
    !exact(result.workerPublicationPage,['next'])||result.workerPublicationPage.next!==null&&
      (typeof result.workerPublicationPage.next!=='string'||!publicationCursor.test(result.workerPublicationPage.next)||result.published.length!==10)||
    ['workers','accountants','groups','rates','groupAssignments','sources','drafts'].some(k=>!Array.isArray(result[k])||result[k].length!==0))
    return reply(503,{error:'unavailable'});
  }
  if(action===staffHistoryAction&&(!staffScope(result,organizationId,s)||!Array.isArray(result.items)||result.items.length>10||
    !result.items.every(validHistoryItem)||new Set(result.items.map(x=>x.id)).size!==result.items.length||
    result.next!==null&&(typeof result.next!=='string'||!publicationCursor.test(result.next)||result.items.length!==10||
      result.next.split('~')[1]!==result.items.at(-1)?.id)))return reply(503,{error:'unavailable'});
  if(action===staffPeriodAction&&(!staffScope(result,organizationId,s)||result.role!=='agency_admin'||result.sourceId!==value.sourceId||
    result.kind!==value.kind||!Array.isArray(result.documents)||result.documents.some(x=>!id(x?.id)||x.document?.source?.agencyId!==organizationId)))
    return reply(503,{error:'unavailable'});
  return reply(200,result);
 }catch(e){const code=e?.code;const specific=requestedAction==='issue'&&code==='23505'?factoryIssueErrors.get(e.message):undefined;if(specific)return reply(409,{error:specific});return reply(code==='42501'?403:code==='23505'||code==='P0001'||code==='P0002'?409:['22023','22007','22008','23514'].includes(code)?400:503,{error:code==='P0002'?'unresolved':code==='P0001'?'period-closed':code==='23505'?'conflict':code==='42501'?'denied':['22023','22007','22008','23514'].includes(code)?'invalid':'unavailable'})}};
}
