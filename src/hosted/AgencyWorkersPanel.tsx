import {Link} from 'react-router-dom';
import {payrollWorkspaceCopy} from './payroll-workspace-copy';
import {useEffect,useMemo,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {AgencyWorkerCardForm,PendingWorkerList,readWorkerCards,type WorkerCards} from './AgencyWorkerCards';
import {workerProvisionCopy} from './worker-provisioning-copy';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {AgencyWorkerActivity} from './AgencyWorkerActivity';
import {factoryWorkerActivityRows,recordedActivityMinutes} from './agency-worker-activity';
import {WorkerPayEstimateSettings} from './WorkerPayEstimateSettings';
import {agencyWorkerCopy} from './agency-workers-copy';
import {agencyRosterAssignments,matchesAgencyRosterSite,type WorkAssignment} from './agency-roster-assignments';
import {factoryCall,parseSetupContext,type SetupContext} from './factory-enrollment';
import {factoryHoursCall,parseFactoryHours,type FactoryHoursContext} from './factory-timecards';
import {memberNamesCall,useMemberNames} from './MemberNames';
import {accountCall} from './worker-account';
import {workerCall} from './worker-enrollment';
import type {useAgencyApplications} from './agency-applications';
import {useBellAnchor} from './notification-navigation';
import {minutesLabel,parseTimecards,timecardCall,type TimecardContext,type ShiftData} from './timecards';
import {warsawEstimateMonth} from './worker-pay-estimate-form';
import {calendarDate} from './worker-calendar-data';
import {readWithRetry} from './retry-read';
import {useAutoRetryWake} from './auto-retry';

type Props={organizationId:string;enrollmentEnabled:boolean;applicationQueue:ReturnType<typeof useAgencyApplications>;provisioningEnabled?:boolean;productionsEnabled:boolean;lifecycleEnabled:boolean;namesEnabled:boolean;factoryHoursEnabled?:boolean;timecardsEnabled?:boolean;absencesEnabled?:boolean;estimatesEnabled?:boolean;siteId?:string;initialSection?:'roster'|'applications'};
type Member={membershipId:string;state:string;endedAt:string|null};
type WorkersResponse={organizationId:string;workers:Member[]};
type UiDrawer={type:'email';cardId?:string}|{type:'worker';id:string}|{type:'activity';id:string};
type CopyKey=keyof typeof agencyWorkerCopy.en;
const ROSTER_PAGE_SIZE=25;
const hoursCopy={
 en:{month:'Hours month',total:'Hours',unavailable:'Could not load worked hours.'},
 pl:{month:'Miesiąc rozliczenia godzin',total:'Godziny',unavailable:'Nie udało się wczytać przepracowanych godzin.'},
 ru:{month:'Месяц учёта часов',total:'Часы',unavailable:'Не удалось загрузить отработанные часы.'},
 uk:{month:'Місяць обліку годин',total:'Години',unavailable:'Не вдалося завантажити відпрацьовані години.'},
};
type HoursRead={org:string;month:string;context?:TimecardContext;failed?:true;denied?:true};
const validMonth=/^20\d{2}-(0[1-9]|1[0-2])$/;
function rosterHourRows(org:string,internal?:TimecardContext,factory?:FactoryHoursContext){
 const shifts=new Map<string,{worker:string;site:string;month:string;minutes:number;revision:number}>();
 function add(key:string,worker:string,site:string,revision:number,data:ShiftData){
  if(!calendarDate(data.localDate)||!Number.isSafeInteger(data.paidMinutes)||data.paidMinutes<=0)return;
  if((shifts.get(key)?.revision??0)<revision)
   shifts.set(key,{worker,site,month:data.localDate.slice(0,7),minutes:data.paidMinutes,revision});
 }
 if(internal?.organizationId===org&&internal.role==='agency_admin')for(const s of internal.shifts)
  add('internal:'+s.id,s.membershipId,s.worksiteId,s.revision,s.data);
 if(factory?.organizationId===org&&factory.role==='agency_admin')for(const s of factoryWorkerActivityRows(factory,org))
  add('factory:'+s.id,s.membershipId,s.worksiteId,s.revision,{...s.data,paidMinutes:recordedActivityMinutes(s,Date.now())});
 return [...shifts.values()];
}
const uuid=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const localDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const validDay=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'));

export function AgencyWorkersPanel({organizationId,enrollmentEnabled,applicationQueue,provisioningEnabled=false,productionsEnabled,lifecycleEnabled,namesEnabled,factoryHoursEnabled=false,timecardsEnabled=false,absencesEnabled=false,estimatesEnabled=false,siteId,initialSection='roster'}:Props){
 const {t,i18n}=useTranslation();
 const lang=(i18n.resolvedLanguage??'en').toLowerCase().split('-')[0];
 const strings=agencyWorkerCopy[lang as keyof typeof agencyWorkerCopy]??agencyWorkerCopy.en;
 const copy=(key:CopyKey)=>strings[key];
 const hoursText=hoursCopy[lang as keyof typeof hoursCopy]??hoursCopy.en;
 const provision=workerProvisionCopy(lang);
 const dates=new Intl.DateTimeFormat(lang,{dateStyle:'medium',timeZone:'Europe/Warsaw'});
 const queuePath='agency/'+organizationId;
 const [section,setSection]=useState(initialSection),[revision,R]=useState(0);
 const {rows:applications,failed:queueFailed,refresh:refreshQueue,remove:removeApplication}=applicationQueue;
 useBellAnchor(section==='applications');
 const [setup,S]=useState<SetupContext>(),[factory,F]=useState<FactoryHoursContext>();
 const [members,M]=useState<WorkersResponse>();
 const [rosterFailures,setRosterFailures]=useState<string[]>([]);
 const [approvedWorkers,setApprovedWorkers]=useState<Record<string,string>>({});
 const [page,setPage]=useState(0);
 const [selectedMonth,setSelectedMonth]=useState('');
 const currentMonth=warsawEstimateMonth(),month=selectedMonth||currentMonth;
 const [factoryFailure,setFactoryFailure]=useState<{org:string;month:string}>();
 const [hoursRead,setHoursRead]=useState<HoursRead>(),[hoursRevision,refreshHours]=useState(0);
 const [filter,G]=useState(siteId??''),[query,Search]=useState('');
 const [drawer,open]=useState<UiDrawer>();
 const rosterShown=section==='roster';
 const cardsNeeded=rosterShown||drawer?.type==='email';
 const [workerCards,WC]=useState<WorkerCards>(),[cardsError,WE]=useState(false),[cardsRevision,WR]=useState(0);
 const [target,T]=useState(''),[source,From]=useState(''),[day,D]=useState(localDay);
 const [name,N]=useState(''),[confirmedEnd,CE]=useState(false);
 const [busy,B]=useState(false),[estimateBusy,setEstimateBusy]=useState(false),[notice,U]=useState<CopyKey|'nameSaved'|'approved'>(),[error,E]=useState(false);
 const pending=useRef(false),panel=useRef<HTMLElement>(null),lastWake=useRef(0);
 const {context:names,state:nameState,label}=useMemberNames(namesEnabled&&rosterShown?organizationId:undefined,revision);
 const scopedNames=names?.organizationId===organizationId?names:undefined;
 const scopedSetup=setup?.memberships.some(row=>row.organizationId===organizationId&&row.role==='agency_admin')?setup:undefined;
 const scopedFactory=factory?.organizationId===organizationId&&factory.role==='agency_admin'?factory:undefined;
 const scopedMembers=members?.organizationId===organizationId?members:undefined;
 const scopedHours=hoursRead?.org===organizationId&&hoursRead.month===month?hoursRead:undefined;
 const scopedFactoryHours=scopedFactory?.scopeMonth===month?scopedFactory:undefined;
 const scopedInternal=timecardsEnabled&&!scopedHours?.failed?scopedHours?.context:undefined;
 useEffect(()=>{
  if(!rosterShown||!timecardsEnabled)return;
  const c=new AbortController();
  const fail=(error?:unknown)=>setHoursRead({org:organizationId,month,failed:true,...(error instanceof Error&&['denied','login'].includes(error.message)?{denied:true as const}:{})});
  const deadline=window.setTimeout(()=>{fail();c.abort()},60000);
  const deferred=window.setTimeout(()=>{
   void readWithRetry(signal=>timecardCall(organizationId,'context-live',undefined,signal,month).then(result=>parseTimecards(result,organizationId)),c.signal,3).then(context=>{
    if(context.role!=='agency_admin'||context.scopeMonth!==month)throw Error('denied');
    if(!c.signal.aborted)setHoursRead({org:organizationId,month,context});
   }).catch(error=>{if(!c.signal.aborted)fail(error)}).finally(()=>window.clearTimeout(deadline));
  },0);
  return()=>{window.clearTimeout(deferred);window.clearTimeout(deadline);c.abort()};
 },[organizationId,rosterShown,timecardsEnabled,hoursRevision,month]);
 useEffect(()=>{
  if(!provisioningEnabled||siteId||!cardsNeeded)return;
  const c=new AbortController();WE(false);
  void readWithRetry(signal=>workerCall(queuePath+'/cards',undefined,signal).then(readWorkerCards),c.signal,3).then(v=>{if(!c.signal.aborted)WC(v)}).catch(()=>{if(!c.signal.aborted)WE(true)});
  return()=>c.abort();
 },[queuePath,cardsRevision,provisioningEnabled,siteId,cardsNeeded]);

 useEffect(()=>{
  if(!rosterShown)return;
  const c=new AbortController();setRosterFailures([]);
  const waiting=new Set([...(productionsEnabled?['setup']:[]),...(lifecycleEnabled?['roster']:[])]);
  const fail=(key:string)=>{if(!c.signal.aborted)setRosterFailures(v=>v.includes(key)?v:[...v,key])};
  const timer=window.setTimeout(()=>{
   setRosterFailures(v=>[...new Set([...v,...waiting])]);c.abort();
  },60000);
  if(productionsEnabled)void readWithRetry(signal=>factoryCall('context',undefined,signal).then(parseSetupContext),c.signal,3).then(v=>{
   if(!v.memberships.some(m=>m.organizationId===organizationId&&m.role==='agency_admin'))throw Error('denied');
   if(!c.signal.aborted)S(v);
  }).catch(()=>fail('setup')).finally(()=>waiting.delete('setup'));
  if(lifecycleEnabled)void readWithRetry(signal=>accountCall('agency-context',{organizationId},signal),c.signal,3).then(result=>{
   const v=result as WorkersResponse;
   if(v?.organizationId!==organizationId||!Array.isArray(v.workers)||v.workers.some(w=>!uuid(w.membershipId)||typeof w.state!=='string'))throw Error('unavailable');
   if(!c.signal.aborted)M(v);
  }).catch(()=>fail('roster')).finally(()=>waiting.delete('roster'));
  return()=>{window.clearTimeout(timer);c.abort()};
 },[organizationId,productionsEnabled,lifecycleEnabled,revision,rosterShown]);
 useEffect(()=>{
  if(!rosterShown||!factoryHoursEnabled)return;
  const c=new AbortController();setFactoryFailure(undefined);
  const fail=()=>{if(!c.signal.aborted)setFactoryFailure({org:organizationId,month})};
  const timer=window.setTimeout(()=>{fail();c.abort()},60000);
  void readWithRetry(signal=>factoryHoursCall(organizationId,'context',undefined,signal,{month}).then(result=>parseFactoryHours(result,organizationId)),c.signal,3).then(v=>{
   if(v.role!=='agency_admin'||v.scopeMonth!==month)throw Error('denied');
   if(!c.signal.aborted)F(v);
  }).catch(fail).finally(()=>window.clearTimeout(timer));
  return()=>{window.clearTimeout(timer);c.abort()};
 },[organizationId,factoryHoursEnabled,revision,rosterShown,month]);
 // A final denial of the month read must not keep the timer retrying.
 useAutoRetryWake(rosterShown&&(rosterFailures.length>0||!!factoryFailure||!!hoursRead?.failed&&!hoursRead.denied),revision,()=>R(n=>n+1));
 useEffect(()=>{
  if(section!=='roster')return;
  const wake=()=>{const at=Date.now();if(!document.hidden&&!pending.current&&at-lastWake.current>=5000){lastWake.current=at;R(n=>n+1)}};
  window.addEventListener('focus',wake);document.addEventListener('visibilitychange',wake);
  return()=>{window.removeEventListener('focus',wake);document.removeEventListener('visibilitychange',wake)};
 },[section,organizationId,siteId]);
 useEffect(()=>{
  setSection(initialSection);setPage(0);G(siteId??'');Search('');open(undefined);U(undefined);E(false);
 },[organizationId,siteId,initialSection]);
 useEffect(()=>{setApprovedWorkers({});setSelectedMonth('')},[organizationId]);
 useEffect(()=>{
  if(!scopedMembers||!scopedNames)return;
  const knownMembers=new Set(scopedMembers.workers.map(w=>w.membershipId));
  const knownNames=new Set(scopedNames.workers.filter(w=>w.organizationId===organizationId&&w.name).map(w=>w.membershipId));
  setApprovedWorkers(previous=>{
   const ids=Object.keys(previous).filter(id=>knownMembers.has(id)&&knownNames.has(id));
   if(!ids.length)return previous;
   const next={...previous};for(const id of ids)delete next[id];return next;
  });
 },[scopedMembers,scopedNames,organizationId]);

 const internalSites=scopedSetup?.worksites.filter(w=>w.ownerId===organizationId&&w.organizationId===organizationId&&w.ownerKind==='agency')??[];
 const connectedSites=scopedFactory?.sites.filter(site=>scopedSetup?.connections.some(c=>c.agencyId===organizationId&&c.worksiteId===site.id&&c.state==='active'))??[];
 const sites=[...internalSites.map(s=>({...s,kind:'internal' as const})),...connectedSites.map(s=>({...s,kind:'factory' as const}))]
  .sort((a,b)=>a.name.localeCompare(b.name,lang));
 const dateNow=Date.now();
 const currentAt=(a:WorkAssignment,at:number)=>Date.parse(a.startsAt)<=at&&(!a.endsAt||Date.parse(a.endsAt)>at);
 const startInstant=day===localDay()?dateNow:Date.parse(day+'T00:00:00Z');
 const siteById=new Map(sites.map(site=>[site.id,site]));
 const internalIds=new Set(internalSites.map(site=>site.id));
 const connectedIds=new Set(connectedSites.map(site=>site.id));
 const assignmentsByWorker=agencyRosterAssignments(organizationId,internalIds,connectedIds,scopedSetup?.assignments??[],scopedFactory?.placements??[]);
 const factoryHoursFailed=factoryFailure?.org===organizationId&&factoryFailure.month===month;
 const assignmentLoadFailed=rosterFailures.includes('setup')||factoryHoursFailed;
 const assignmentsReady=!assignmentLoadFailed&&(!productionsEnabled||!!scopedSetup)&&(!factoryHoursEnabled||!!scopedFactory);
 const noAssignmentText=assignmentsReady?copy('unassigned'):copy(assignmentLoadFailed?'placementsUnavailable':'placementsChecking');
 const workAssignments=(id:string)=>assignmentsByWorker.get(id)??[];
 const entries=new Map(scopedNames?.workers.filter(w=>w.organizationId===organizationId).map(w=>[w.membershipId,w]));
 const lifecycle=new Map(scopedMembers?.workers.map(w=>[w.membershipId,w]));
 const active=new Set([...(scopedMembers?.workers.filter(w=>w.state==='active'&&!w.endedAt).map(w=>w.membershipId)
  ??[...(scopedSetup?.workers.filter(w=>w.organizationId===organizationId).map(w=>w.id)??[]),
     ...Array.from(entries.values()).filter(w=>w.state==='active').map(w=>w.membershipId)]),
  ...Object.keys(approvedWorkers).filter(id=>{const w=lifecycle.get(id);return !w||w.state==='active'&&!w.endedAt})]);
 const effectiveFilter=siteId??filter,q=query.trim().toLocaleLowerCase(lang);
 const hoursSite=effectiveFilter==='none'?undefined:effectiveFilter||undefined;
 const siteKind=hoursSite?siteById.get(hoursSite)?.kind:undefined;
 const needsInternal=timecardsEnabled&&siteKind!=='factory';
 const needsFactory=factoryHoursEnabled&&siteKind!=='internal';
 const hoursAvailable=needsInternal||needsFactory;
 const hoursFailed=Boolean(needsInternal&&scopedHours?.failed||needsFactory&&factoryHoursFailed);
 const hoursReady=hoursAvailable&&!hoursFailed&&(!needsInternal||!!scopedInternal)&&(!needsFactory||!!scopedFactoryHours);
 const hourRows=useMemo(()=>rosterHourRows(organizationId,scopedInternal,factoryHoursEnabled?scopedFactoryHours:undefined),
  [organizationId,scopedInternal,scopedFactoryHours,factoryHoursEnabled]);
 const hourTotals=useMemo(()=>{
  const totals=new Map<string,number>();
  for(const s of hourRows)if((!hoursSite||s.site===hoursSite)&&s.month===month)totals.set(s.worker,(totals.get(s.worker)??0)+s.minutes);
  return totals;
 },[hourRows,hoursSite,month]);
 const retryHours=()=>{setHoursRead(undefined);refreshHours(n=>n+1)};
 const retryFactoryHours=()=>R(n=>n+1);
 const totalFor=(worker:string)=>hoursReady?minutesLabel(hourTotals.get(worker)??0):'\u2014';
 const fallbackName=(id:string)=>copy('workerFallback')+' · '+id.slice(-8);
 const displayName=(id:string)=>entries.get(id)?.name?label(id):approvedWorkers[id]||(entries.has(id)?label(id):fallbackName(id));
 const namesPending=namesEnabled&&!scopedNames&&nameState==='checking';
 const roster=[...active].flatMap(id=>{
  const assignments=workAssignments(id).filter(a=>currentAt(a,dateNow));
  if(!matchesAgencyRosterSite(assignments,effectiveFilter,assignmentsReady))return [];
  const display=displayName(id);
  if(q&&!display.toLocaleLowerCase(lang).includes(q))return [];
  const assignedSites=[...new Set(assignments.map(a=>a.worksiteId))].flatMap(id=>{const site=siteById.get(id);return site?[site]:[]}).sort((a,b)=>a.name.localeCompare(b.name,lang));
  const group=(effectiveFilter&&effectiveFilter!=='none'?siteById.get(effectiveFilter):assignedSites[0])?.name??'';
  return [{id,display,assignedSites,group}];
 }).sort((a,b)=>a.group.localeCompare(b.group,lang)||a.display.localeCompare(b.display,lang,{numeric:true})||a.id.localeCompare(b.id));
 const totalPages=Math.ceil(roster.length/ROSTER_PAGE_SIZE),currentPage=Math.min(page,Math.max(0,totalPages-1));
 const visibleRows=roster.slice(currentPage*ROSTER_PAGE_SIZE,(currentPage+1)*ROSTER_PAGE_SIZE);
 const groups=[...new Set(visibleRows.map(w=>w.group))];
 const id=drawer?.type==='worker'?drawer.id:undefined;
 const activityId=drawer?.type==='activity'?drawer.id:undefined;
 const entry=id?entries.get(id):undefined;
 const current=entry?.state==='active'?entry:undefined;
 const moves= id?workAssignments(id).filter(a=>internalSites.some(s=>s.id===a.worksiteId)&&currentAt(a,startInstant)):[];
 const originAssignment=moves.find(a=>a.worksiteId===source)??(moves.length===1?moves[0]:undefined);
 const targetSite=sites.find(s=>s.id===target);
 const duplicate=id&&workAssignments(id).some(a=>a.worksiteId===target&&(!a.endsAt||Date.parse(a.endsAt)>startInstant));
 const rosterReady=Boolean(active.size||scopedMembers||
  ((!lifecycleEnabled||rosterFailures.includes('roster'))&&(scopedSetup||scopedNames)));
 const filterUnavailable=Boolean(effectiveFilter&&(rosterFailures.includes('setup')||factoryHoursFailed));
 const rosterEnabled=productionsEnabled||lifecycleEnabled||namesEnabled;
 const loadFailed=!rosterReady&&(rosterFailures.some(k=>k==='roster'||k==='setup')||namesEnabled&&nameState==='unavailable');
 const reset=()=>{T(siteId??'');From('');D(localDay());N('');CE(false);U(undefined);E(false)};
 const dismiss=()=>{const id=drawer?.type==='worker'?drawer.id:'';open(undefined);reset();if(id)requestAnimationFrame(()=>{(panel.current?.querySelector<HTMLElement>('[data-worker-settings='+CSS.escape(id)+']')??panel.current?.querySelector<HTMLElement>('.agency-worker-tabs button'))?.focus()})};
 function selectWorker(id:string){
  if(busy)return;reset();N(entries.get(id)?.name??'');open({type:'worker',id});
 }
 async function run(task:()=>Promise<void>,done?:CopyKey|'nameSaved'|'approved'){
  if(pending.current||estimateBusy)return;
  pending.current=true;B(true);U(undefined);E(false);
  try{await task();U(done)}catch{E(true)}finally{pending.current=false;B(false)}
 }
 function saveOptions(){
  if(!id||!targetSite||!validDay(day)||duplicate||!active.has(id))return;
  const payload={worksiteId:targetSite.id,membershipId:id,startsAt:new Date(day===localDay()?Date.now():startInstant).toISOString()};
  if(targetSite.kind==='factory'){
   void run(async()=>{
    await factoryHoursCall(organizationId,'propose-placement',{...payload,operationId:crypto.randomUUID()});R(x=>x+1);T('');
   },'requested');return;
  }
  if(moves.length&&!originAssignment)return;
  void run(async()=>{
   if(originAssignment)await factoryCall('transfer-internal',{...payload,fromWorksiteId:originAssignment.worksiteId});
   else await factoryCall('assign-internal',payload);
   R(x=>x+1);T('');From('');
  },originAssignment?'moved':'assigned');
 }
 const status=error?<p className="registration-error" role="alert">{copy('rejected')}</p>:notice?<p role="status">{notice==='approved'?t('workerEnrollment.approved'):notice==='nameSaved'?t('memberNames.saved'):copy(notice)}</p>:null;
 return <section ref={panel} className="agency-worker-panel" aria-label={copy('roster')}>
  {estimatesEnabled&&!siteId&&section==='roster'&&<div className="form-actions"><Link className="button button--outline button--small" to={'/workspace/'+organizationId+'/payslips#base-payroll'}>{payrollWorkspaceCopy(lang).base}</Link></div>}
  <nav className="agency-worker-tabs" aria-label={copy('roster')}>
   <button type="button" className={'button '+(section==='roster'?'button--primary':'button--outline')} aria-pressed={section==='roster'} disabled={busy} onClick={()=>{setSection('roster');U(undefined);E(false)}}>{copy('roster')}</button>
   {!siteId&&<button type="button" className={'button '+(section==='applications'?'button--primary':'button--outline')} aria-pressed={section==='applications'} disabled={busy} onClick={()=>{setSection('applications');U(undefined);E(false)}}>{copy('applications')}</button>}
   {provisioningEnabled&&!siteId&&<button type="button" className="button button--primary" disabled={busy} onClick={()=>{reset();open({type:'email'})}}>{provision.createAccount}</button>}
  </nav>
  <div key={section} className="agency-production-leaf">
  {section==='roster'?<section className="dashboard-panel" aria-busy={rosterEnabled&&!rosterReady&&!loadFailed}>
   <div className="agency-worker-filter">
    {!siteId&&<label className="field-label">{copy('production')}<select value={filter} onChange={e=>{G(e.target.value);setPage(0)}}>
     <option value="">{copy('allProductions')}</option><option value="none">{copy('unassigned')}</option>
     {sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
    <label className="field-label">{copy('search')}<input type="search" maxLength={120} value={query} onChange={e=>{Search(e.target.value);setPage(0)}}/></label>
    {hoursAvailable&&<label className="field-label">{hoursText.month}<input type="month" min="2000-01" max="2099-12" value={month} onChange={e=>{if(validMonth.test(e.target.value))setSelectedMonth(e.target.value)}}/></label>}
    {rosterEnabled&&<button type="button" className="button button--outline button--small" disabled={busy} onClick={()=>R(n=>n+1)}>{copy('refreshRoster')}</button>}
   </div>
   {loadFailed&&<div className="agency-worker-status" role="alert"><p>{copy('rosterUnavailable')}</p><button type="button" className="button button--outline button--small" onClick={()=>R(n=>n+1)}>{copy('retry')}</button></div>}
   {!rosterEnabled&&<p>{copy('noPermission')}</p>}
   {rosterEnabled&&!rosterReady&&!loadFailed&&<p role="status">{copy('load')}</p>}
   {rosterReady&&namesPending&&<p role="status">{t('memberNames.checking')}</p>}
   {rosterReady&&hoursFailed&&<p className="muted-copy" role="status">{hoursText.unavailable} <button type="button" className="button button--outline button--small" onClick={()=>{if(needsInternal&&scopedHours?.failed)retryHours();if(needsFactory&&factoryHoursFailed)retryFactoryHours()}}>{copy('retry')}</button></p>}
   {rosterReady&&active.size>0&&(!namesEnabled||nameState==='unavailable')&&<p role="status">{t('memberNames.unavailable')}{namesEnabled&&<> <button type="button" className="button button--outline button--small" onClick={()=>R(n=>n+1)}>{copy('retry')}</button></>}</p>}
   {filterUnavailable&&<p role="status">{copy('rosterUnavailable')} <button type="button" className="button button--outline button--small" onClick={()=>R(n=>n+1)}>{copy('retry')}</button></p>}
   {rosterReady&&effectiveFilter==='none'&&!assignmentsReady&&!filterUnavailable&&<p role="status">{noAssignmentText}</p>}
   {rosterReady&&!loadFailed&&!filterUnavailable&&(effectiveFilter!=='none'||assignmentsReady)&&!(namesPending&&q)&&!roster.length&&<p>{copy(active.size?'noMatches':'emptyRoster')}</p>}
   {groups.map(group=><section className="agency-worker-group" key={group||'unassigned'}>
    <h3>{group||noAssignmentText}</h3><ul>{visibleRows.filter(w=>w.group===group).map(w=><li key={w.id}>
     <button type="button" className="agency-worker-activity-link" aria-haspopup="dialog" disabled={busy} onClick={()=>open({type:'activity',id:w.id})}><strong>{w.display}{hoursAvailable&&<> {'\u00b7'} {hoursText.total}: {totalFor(w.id)}</>}</strong><span className="muted-copy">{w.assignedSites.map(s=>s.name).join(' · ')||noAssignmentText}</span></button>
     <button type="button" className="button button--outline button--small" data-worker-settings={w.id} onClick={()=>selectWorker(w.id)}>{copy('options')}</button>
    </li>)}</ul></section>)}
   {totalPages>1&&<div className="agency-worker-status" role="group" aria-label={copy('roster')}>
    <button type="button" className="button button--outline button--small" disabled={!currentPage} onClick={()=>setPage(currentPage-1)}>{copy('previous')}</button>
    <span role="status">{(currentPage*ROSTER_PAGE_SIZE)+1}–{Math.min((currentPage+1)*ROSTER_PAGE_SIZE,roster.length)} / {roster.length}</span>
    <button type="button" className="button button--outline button--small" disabled={currentPage+1>=totalPages} onClick={()=>setPage(currentPage+1)}>{copy('next')}</button>
   </div>}
   {provisioningEnabled&&!siteId&&<PendingWorkerList value={workerCards} error={cardsError} onOpen={cardId=>{reset();open({type:'email',cardId});WR(n=>n+1)}}/>}
  </section>:<section className="dashboard-panel" aria-busy={enrollmentEnabled&&!applications&&!queueFailed}>
   <h2>{copy('applications')}</h2>
   {!enrollmentEnabled?<p>{copy('noPermission')}</p>:<>
   <p>{t('workerEnrollment.reviewHint')}</p>
   {queueFailed?<div className="agency-worker-status" role="alert"><p>{copy('applicationsUnavailable')}</p><button type="button" className="button button--outline button--small" onClick={refreshQueue}>{copy('retry')}</button></div>
   :!applications?<p role="status">{copy('load')}</p>:!applications.length?<p>{t('workerEnrollment.emptyQueue')}</p>:
   <ul className="agency-worker-applications">{applications.map(a=><li key={a.application_id} id={'agency-application-'+a.application_id} tabIndex={-1}><div>
    {a.firstName&&a.lastName?<><strong>{a.firstName} {a.lastName}</strong>{a.email&&<p>{a.email}</p>}</>:<strong>{t('workerEnrollment.applicantMissing')}</strong>}
    <small>{t('workerEnrollment.reference')}: <code>{a.application_id}</code></small><p>{dates.format(new Date(a.claimed_at))}</p></div>
    <button type="button" className="button button--primary button--small" disabled={busy} onClick={()=>void run(async()=>{
     const result=await workerCall(queuePath+'/approve',{applicationId:a.application_id}) as {application?:{application_id:string;status:string;worker_membership_id:string}};
     const receipt=result?.application;
     if(receipt?.application_id!==a.application_id||receipt.status!=='approved'||!uuid(receipt.worker_membership_id))throw Error('unavailable');
     const declaredName=[a.firstName,a.lastName].filter(Boolean).join(' ');
     setApprovedWorkers(v=>({...v,[receipt.worker_membership_id]:declaredName}));removeApplication(a.application_id);R(n=>n+1);
    },'approved')}>{t('workerEnrollment.approve')}</button></li>)}</ul>}
   </>}
  </section>}
  </div>
  {!drawer&&status}
  {activityId&&<AgencyBookDrawer key={'activity/'+activityId} centered title={entries.has(activityId)?label(activityId,false):displayName(activityId)} closeLabel={copy('close')} onClose={dismiss}>
   {active.has(activityId)?<AgencyWorkerActivity scope={{organizationId,membershipId:activityId,siteId:hoursSite}} timecardsEnabled={timecardsEnabled} factoryHoursEnabled={factoryHoursEnabled} absencesEnabled={absencesEnabled} estimatesEnabled={estimatesEnabled} sharedInternal={{context:scopedInternal,loading:!scopedHours,retry:retryHours}} sharedFactory={{context:factoryHoursFailed?undefined:scopedFactoryHours,loading:!scopedFactoryHours&&!factoryHoursFailed,retry:retryFactoryHours}} initialMonth={month} onMonthChange={setSelectedMonth}/>
    :<p role="status">{copy('rosterUnavailable')}</p>}
  </AgencyBookDrawer>}
  {drawer&&drawer.type!=='activity'&&<AgencyBookDrawer title={drawer.type==='email'?provision.createAccount:copy('settings')} closeLabel={copy('close')} centered={drawer.type==='email'} busy={busy||estimateBusy} onClose={dismiss}>
   {drawer.type==='email'?(drawer.cardId&&!workerCards?.cards.some(c=>c.id===drawer.cardId)
    ?<p role="status">{copy(cardsError?'rosterUnavailable':'load')}</p>
    :<AgencyWorkerCardForm key={drawer.cardId??'new'} organizationId={organizationId} sites={internalSites}
      card={workerCards?.cards.find(c=>c.id===drawer.cardId)} mailEnabled={workerCards?.mailEnabled===true}
      onSaved={cardId=>{open({type:'email',cardId});WR(n=>n+1)}}/>):id&&<>
    <p className="agency-worker-person">{displayName(id)}</p>
    {active.has(id)&&(factoryHoursEnabled||timecardsEnabled||absencesEnabled)&&<button type="button" className="button button--outline" aria-haspopup="dialog" disabled={busy||estimateBusy} onClick={()=>open({type:'activity',id})}>{hoursText.total}</button>}
    {id&&workAssignments(id).length>0&&<ul className="agency-worker-placement-list">{workAssignments(id).map(a=>{
     const site=sites.find(s=>s.id===a.worksiteId);return site?<li key={a.worksiteId}>{site.name}{Date.parse(a.startsAt)>dateNow?' · '+copy('planned').replace('{{date}}',dates.format(new Date(a.startsAt))):''}</li>:null;
    })}</ul>}
    {scopedFactory?.placements.filter(a=>a.agencyId===organizationId&&a.membershipId===id&&a.state==='pending').map(a=><p key={a.id} className="muted-copy">{sites.find(s=>s.id===a.worksiteId)?.name} · {copy('pending')}</p>)}
    {active.has(id)&&<>
     {estimatesEnabled&&<WorkerPayEstimateSettings key={organizationId+'/'+id} organizationId={organizationId} workerId={id}
      disabled={busy} onSaving={setEstimateBusy}/>}
     {productionsEnabled&&scopedSetup&&<section className="agency-book-section">
      <h3>{moves.length?copy('move'):copy('assign')}</h3>
      {!sites.length?<p>{copy('emptySites')}</p>:<form className="auth-form" onSubmit={e=>{e.preventDefault();saveOptions()}}>
       <label className="field-label">{copy('toProduction')}<select value={target} disabled={busy} required onChange={e=>T(e.target.value)}><option value="">{t('factoryEnrollment.select')}</option>
        {sites.map(s=><option key={s.id} value={s.id} disabled={workAssignments(id).some(a=>a.worksiteId===s.id&&(!a.endsAt||Date.parse(a.endsAt)>startInstant))}>{s.name}</option>)}</select></label>
       {targetSite?.kind!=='factory'&&moves.length>1&&<label className="field-label">{copy('fromProduction')}<select value={source} disabled={busy} required onChange={e=>From(e.target.value)}><option value="">{t('factoryEnrollment.select')}</option>{moves.map(a=><option key={a.worksiteId} value={a.worksiteId}>{sites.find(s=>s.id===a.worksiteId)?.name}</option>)}</select></label>}
       <label className="field-label">{copy('starts')}<input type="date" value={day} min={localDay()} required disabled={busy} onChange={e=>D(e.target.value)}/></label>
       <button className="button button--primary" disabled={busy||!targetSite||!validDay(day)||Boolean(duplicate)||targetSite.kind!=='factory'&&moves.length>1&&!originAssignment}>{targetSite?.kind==='factory'?copy('sendFactory'):originAssignment?copy('move'):copy('assign')}</button>
      </form>}
     </section>}
     {namesEnabled&&current&&scopedNames?.canEdit&&<details className="agency-book-section" onToggle={e=>{if(e.currentTarget.open)N(current.name??'')}}><summary>{t('memberNames.edit')}</summary><form className="auth-form" onSubmit={e=>{
      e.preventDefault();if(name.trim().length<2||name.trim()===current.name)return;
      void run(async()=>{await memberNamesCall(organizationId,{membershipId:id,name:name.trim(),revision:current.revision,confirmed:true,operationId:crypto.randomUUID()});R(n=>n+1)},'nameSaved');
     }}>
      <label className="field-label">{t('memberNames.name')}<input autoComplete="off" value={name} required minLength={2} maxLength={120} disabled={busy} onChange={e=>N(e.target.value)}/></label>
      <button className="button button--outline" disabled={busy||name.trim().length<2||name.trim()===current.name}>{t('memberNames.save')}</button>
     </form></details>}
     {lifecycleEnabled&&scopedMembers?.workers.some(w=>w.membershipId===id&&w.state==='active'&&!w.endedAt)&&<section className="agency-book-section"><h3>{copy('danger')}</h3>
      <p>{t('workerAccount.endLead')}</p>
      <label className="personal-confirm"><input type="checkbox" disabled={busy} checked={confirmedEnd} onChange={e=>CE(e.target.checked)}/>{t('workerAccount.confirmEnd')}</label>
      <button type="button" className="button button--outline" disabled={busy||!confirmedEnd} onClick={()=>void run(async()=>{
       const result=await accountCall('end-membership',{organizationId,membershipId:id,operationId:crypto.randomUUID(),confirmed:true}) as {state?:string};
       if(result?.state!=='ended')throw Error('unavailable');dismiss();R(n=>n+1);
      },'removed')}>{copy('danger')}</button>
     </section>}
    </>}
   </>}
   {status}
  </AgencyBookDrawer>}
 </section>;
}

