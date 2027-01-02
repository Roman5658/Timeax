import {useWorkspaceBootPending} from "./HostedLoading";
import {readWorkerHoursWithRecovery,TemporaryReadError,describeReadFailure,type ReadFailure} from './retry-read';
import {useEffect,useMemo,useRef,useState,useId} from 'react';
import {useTranslation} from 'react-i18next';
import {Link,useSearchParams} from 'react-router-dom';
import {ChevronDown,ChevronUp,MessageCircleWarning,Plus} from 'lucide-react';
import {timecardCall,parseTimecards,minutesLabel,type TimecardContext} from './timecards';
import {factoryHoursCall,parseFactoryHours,type FactoryHoursContext} from './factory-timecards';
import {useWorkerFactoryHoursReader} from './WorkerFactoryHoursProvider';
import {useTeamHome} from './team-workflow';
import {personalPayCents,showPersonalPay,type PersonalHourlyRate} from './personal-hourly-rate.ts';
import {workerCalendarCopy,calendarReadDiagnostics,type CalendarReadSource} from './worker-calendar-copy';
import {workerSaveStatus} from './worker-save-status';
import {calendarDayRecords,indexCalendarMonth,workerCalendarRecords,workerCalendarTotals} from './worker-calendar-data';
import {resolveWorkerShiftAssignment,type WorkerShiftSite} from './worker-shift-assignment';
import {WorkerQuickShift,type QuickTemplate} from './WorkerQuickShift';
import {workerShiftCopy} from './worker-shift-copy';
import {connectedTimeCopy} from './connected-time-copy';
import {TeamPanel} from './TeamWorkflow';
import {WorkerTemplateShortcuts} from './WorkerTemplateShortcuts';
import {WorkerTemplateDrawer} from './WorkerTemplateDrawer';
import {shiftDayCopy,shiftDayMarks} from './shift-day-marks';
import {WorkerShiftRows} from './WorkerShiftRows';
import {MissingNfcEndPanel,missingEndCopy,type MissingEnd} from './MissingNfcEnd';
import {WorkerMonthlySummary} from './WorkerMonthlySummary';
import {useWorkerMonthCache} from './use-worker-month-cache';
import {monthCacheCopy,type MonthPreview} from './worker-month-cache';
import {WorkerReviewRequests,reviewCopy} from './WorkerReviewRequests';
import {RightDrawer} from '../modules/workflows/components/RightDrawer';
import '../styles/worker-hosted-calendar.css';

const weekdays=['mon','tue','wed','thu','fri','sat','sun'];
const wardate=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const monthOf=(s:string)=>new Date(s.slice(0,7)+'-01T12:00:00Z');
function dateKey(d:Date){return d.toISOString().slice(0,10)}
export function WorkerCalendar({organizationId,membershipId,enableInternal=true,enableFactory=true,enableTeam=true,personalRate,missingEnds=[],refreshMissingEnds=()=>{}}:{organizationId:string;membershipId:string;enableInternal?:boolean;enableFactory?:boolean;enableTeam?:boolean;personalRate?:PersonalHourlyRate;missingEnds?:MissingEnd[];refreshMissingEnds?:()=>void}){
 const {t,i18n}=useTranslation(),c=workerCalendarCopy(i18n.language),shiftCopy=workerShiftCopy(i18n.language),modeCopy=connectedTimeCopy(i18n.language);
 const lang=(i18n.resolvedLanguage??'en').split('-')[0],saveCopy=workerSaveStatus(lang);
 const planLabel=lang==='ru'?'Смена по графику':lang==='pl'?'Zmiana w grafiku':lang==='uk'?'Запланована зміна':'Scheduled shift';
 const [searchParams]=useSearchParams();
 const anchorMonth=/^20\d{2}-(0[1-9]|1[0-2])$/.test(searchParams.get('month')??'')?searchParams.get('month')!:undefined;
 const anchorDay=/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(searchParams.get('day')??'')?searchParams.get('day')!:undefined;
 const [selected,setSelected]=useState(()=>anchorDay??(anchorMonth?anchorMonth+'-01':wardate())),
  [month,setMonth]=useState(()=>monthOf(anchorDay??anchorMonth??wardate()));
 useEffect(()=>{if(anchorDay){setMonth(monthOf(anchorDay));setSelected(anchorDay)}
  else if(anchorMonth){setMonth(monthOf(anchorMonth));setSelected(anchorMonth+'-01')}},[anchorMonth,anchorDay]);
 const [internalData,setInternal]=useState<TimecardContext>(),[factoryData,setFactory]=useState<FactoryHoursContext>();
 // Month-scoped reads only: the calendar never needs the whole history.
 // A previous month's snapshot is not shown as the shown month while the
 // fresh read runs; the month preview cache covers that gap.
 const shownMonth=dateKey(month).slice(0,7);
 const internal=enableInternal&&internalData?.organizationId===organizationId&&internalData.membershipId===membershipId&&internalData.scopeMonth===shownMonth?internalData:undefined;
 const factory=enableFactory&&factoryData?.organizationId===organizationId&&factoryData.membershipId===membershipId&&factoryData.scopeMonth===shownMonth?factoryData:undefined;
 const reading=useRef(false),lastRead=useRef(0),timecardRead=useRef<AbortController|null>(null);
 const sharedFactory=useWorkerFactoryHoursReader(organizationId,membershipId);
 const teamRead=useTeamHome(organizationId,shownMonth,enableTeam);
 const {value:teamValue,error:teamError,refresh:refreshTeam}=teamRead;
 const teamFailure='failure' in teamRead?teamRead.failure:undefined;
 const team=enableTeam&&teamValue?.role==='worker'&&teamValue.membershipId===membershipId?teamValue:undefined;
 const [revision,refresh]=useState(0),[hoursVerifiedAt,setHoursVerifiedAt]=useState<number>(),[loading,setLoading]=useState(true),[sourceErrors,setSourceErrors]=useState<Partial<Record<'internal'|'factory',ReadFailure>>>({});
 const partial=!!(sourceErrors.internal||sourceErrors.factory);
 const teamIssue=enableTeam&&teamError!=='loading'&&(!team||teamError!=='')?(teamFailure??{kind:teamError==='login'?'login':teamError==='denied'?'denied':'unknown'} as ReadFailure):undefined;
 const issues:{source:CalendarReadSource;failure:ReadFailure;cached:boolean}[]=[];
 if(enableInternal&&sourceErrors.internal)issues.push({source:'internal',failure:sourceErrors.internal,cached:!!internal});
 if(enableFactory&&sourceErrors.factory)issues.push({source:'factory',failure:sourceErrors.factory,cached:!!factory});
 if(teamIssue)issues.push({source:'team',failure:teamIssue,cached:!!team});
 const diagnostics=calendarReadDiagnostics(i18n.language);

 const heading=useId(),detail=useId(),[templateOpen,setTemplateOpen]=useState(false);
 const absenceHeading=useId(),[absenceDay,setAbsenceDay]=useState<string>();
 const [collapsed,setCollapsed]=useState(false),[saved,setSaved]=useState(false),[reviewPending,setReviewPending]=useState<string>(),[connectedSaved,setConnectedSaved]=useState<{day:string;state:'provisional'|'recorded'}>(),[entry,setEntry]=useState<{sites:WorkerShiftSite[];day:string;template?:QuickTemplate}>();
 useEffect(()=>{
  const ctl=new AbortController();timecardRead.current=ctl;
  const exact=<T extends {membershipId:string;role:string;organizationId:string;scopeMonth?:string|null},>(v:T)=>{
   if(v.membershipId!==membershipId||v.role!=='worker'||v.organizationId!==organizationId||v.scopeMonth!==shownMonth)throw Error('Unavailable');
   return v;
  };
  reading.current=true;lastRead.current=Date.now();setLoading(true);setSourceErrors({});setHoursVerifiedAt(undefined);
  const part=async <T,>(source:'internal'|'factory',enabled:boolean,load:()=>Promise<T>,save:(data:T|undefined)=>void)=>{
   if(!enabled){save(undefined);return true}
   try{const v=await load();if(!ctl.signal.aborted)save(v);return !ctl.signal.aborted}
   catch(error){if(!ctl.signal.aborted){
    // Keep only verified same-account rows during a transient outage, not after access denial or a malformed response.
    if(!(error instanceof TemporaryReadError||error instanceof TypeError))save(undefined);
    setSourceErrors(current=>({...current,[source]:describeReadFailure(error)}));
   }return false}
  };
  void Promise.all([
   part('internal',enableInternal,async()=>exact(parseTimecards(await readWorkerHoursWithRecovery(signal=>timecardCall(organizationId,'context-live',undefined,signal,shownMonth),ctl.signal),organizationId)),setInternal),
   part('factory',enableFactory,sharedFactory
    ?async()=>exact(await readWorkerHoursWithRecovery(signal=>sharedFactory.read(signal,'calendar',shownMonth),ctl.signal))
    :async()=>exact(parseFactoryHours(await readWorkerHoursWithRecovery(signal=>factoryHoursCall(organizationId,'context',undefined,signal,{workerMonth:shownMonth}),ctl.signal),organizationId)),setFactory),
  ]).then(results=>{if(!ctl.signal.aborted){reading.current=false;setHoursVerifiedAt(results.every(Boolean)?Date.now():undefined);setLoading(false)}});
  return()=>{ctl.abort();if(timecardRead.current===ctl)timecardRead.current=null;reading.current=false};
 },[organizationId,membershipId,revision,enableInternal,enableFactory,sharedFactory,shownMonth]);
 useEffect(()=>{
  const update=()=>{lastRead.current=Date.now();refresh(n=>n+1)};
  const onReturn=()=>{if(document.visibilityState==='visible'&&!reading.current&&Date.now()-lastRead.current>=30000)update()};
  const changed=(event:Event)=>{sharedFactory?.invalidate(event);timecardRead.current?.abort();update()};
  window.addEventListener('timeax-timecards-changed',changed);window.addEventListener('focus',onReturn);window.addEventListener('online',onReturn);
  document.addEventListener('visibilitychange',onReturn);
  return()=>{window.removeEventListener('timeax-timecards-changed',changed);window.removeEventListener('focus',onReturn);window.removeEventListener('online',onReturn);
   document.removeEventListener('visibilitychange',onReturn)};
 },[sharedFactory]);
 const records=useMemo(()=>workerCalendarRecords({organizationId,membershipId,internal,factory,team}),[organizationId,membershipId,internal,factory,team]);
 const ownReviews=internal?.membershipId===membershipId&&internal.organizationId===organizationId?internal.reviewRequests??[]:[];
 const dayReviews=ownReviews.filter(r=>r.day===selected);
 const monthRecords=useMemo(()=>indexCalendarMonth(dateKey(month).slice(0,7),records),[month,records]);
 const detailRecords=monthRecords.get(selected)??calendarDayRecords(selected,records);
 const missingWords=missingEndCopy(i18n.resolvedLanguage);
 const missingDays=useMemo(()=>{
  const byDay=new Map<string,MissingEnd[]>();
  const warsaw=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'});
  for(const row of missingEnds){
   if(!['open','needs-end','submitted'].includes(row.status)||row.memberId!==membershipId)continue;
   const day=warsaw.format(new Date(row.start));const group=byDay.get(day)??[];group.push(row);byDay.set(day,group);
  }
  return byDay;
 },[missingEnds,membershipId]);
 const dayMissing=missingDays.get(selected)??[];
 const assignment=resolveWorkerShiftAssignment({organizationId,membershipId,internal,factory,internalKnown:!enableInternal||!!internal,factoryKnown:!enableFactory||!!factory});
 function openShift(template?:QuickTemplate){if(!cached&&!loading&&!partial&&assignment.state==='ready'){setSaved(false);setReviewPending(undefined);setConnectedSaved(undefined);setEntry({sites:assignment.sites,day:selected,template})}}
 const dateText=new Intl.DateTimeFormat(i18n.resolvedLanguage||'pl',{dateStyle:'full',timeZone:'UTC'});
 const monthText=new Intl.DateTimeFormat(i18n.resolvedLanguage||'pl',{month:'long',year:'numeric',timeZone:'UTC'}).format(month);
 const count=new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()+1,0)).getUTCDate(),today=wardate();
 function advance(delta:number){
  const shown=new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()+delta,1,12));
  setMonth(shown);setSelected(dateKey(shown));
 }
 const monthly=records.shifts.filter(s=>s.data.localDate.startsWith(dateKey(month).slice(0,7)));
 const {recorded}=workerCalendarTotals(monthly);
 const completeHours=(!enableInternal||!!internal)&&(!enableFactory||!!factory);
 const pendingCount=monthly.filter(s=>s.source==='factory'&&s.status==='needs-confirmation').length+ownReviews.filter(r=>r.state==='pending'&&r.workerResponse==='waiting'&&r.day.startsWith(shownMonth)).length;
 const disputeCount=monthly.filter(s=>s.status==='disputed').length;
 const cacheWords=monthCacheCopy(lang);
 const bad=(kind?:string)=>!!kind&&!['network','timeout','server'].includes(kind);
 const cacheBlocked=bad(sourceErrors.internal?.kind)||bad(sourceErrors.factory?.kind)||bad(teamIssue?.kind);
 // Hours and Team are independent authorized reads. A transient schedule failure
 // must not replace freshly confirmed shift details with a display-only snapshot.
 const verifiedHours=hoursVerifiedAt!==undefined&&completeHours&&!loading&&!partial;
 const verifiedMonth=verifiedHours&&(!enableTeam||!!team&&teamError==='');
 const freshPreview=useMemo<MonthPreview|undefined>(()=>{
  if(!verifiedMonth)return;
  const days:MonthPreview['days']={};
  for(const [day,group] of monthRecords)if(group.shifts.length||group.plans.length||group.absences.length){
   // No IDs, comments, names, rates, documents, NFC data or action flags on disk.
   days[day]={work:group.shifts.length,planned:!!group.plans.length,absence:!!group.absences.length,times:group.shifts.map(row=>({start:row.data.startTime,end:row.data.endTime}))};
  }
  return {recorded,shifts:monthly.length,pending:pendingCount,disputes:disputeCount,days};
 },[verifiedMonth,monthRecords,recorded,monthly.length,pendingCount,disputeCount]);
 const cacheMask=[enableInternal,enableFactory,enableTeam].map(Boolean).map(Number).join('');
 const cache=useWorkerMonthCache(organizationId,membershipId,shownMonth,cacheMask,freshPreview,hoursVerifiedAt,cacheBlocked);
 const cached=!verifiedHours?cache:undefined;
 const updating=loading||enableTeam&&teamError==='loading';
 useWorkspaceBootPending(loading&&!cached);
 const cachedDay=cached?.days[selected];
 const freshness=cached?{updating,label:updating?cacheWords.refresh:cacheWords.old,asOf:cacheWords.asOf+' '+new Intl.DateTimeFormat(i18n.resolvedLanguage||'en',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Warsaw'}).format(cached.savedAt)}:undefined;
 const estimate=showPersonalPay(personalRate)&&(cached||completeHours&&!loading&&!partial)?personalPayCents(personalRate,cached?.recorded??recorded):undefined;
 const estimatedLabel=personalRate?.basis==='net'?t('personalPay.monthNet'):t('personalPay.monthGross');
 const templates=team?.templates.filter(v=>v&&typeof v.name==='string'&&typeof v.id==='string'&&v.data&&/^\d\d:\d\d$/.test(v.data.startTime)&&/^\d\d:\d\d$/.test(v.data.endTime)&&['paid','unpaid'].includes(v.data.breakTreatment)&&Number.isInteger(v.data.breakMinutes)&&v.data.breakMinutes>=0)??[];
 const root='/workspace/'+organizationId,orgShortcutKey=organizationId+':'+membershipId;
 return <>
 <div className="worker-shortcut-surface" data-worker-shortcut-calendar>
<WorkerMonthlySummary loading={loading&&!completeHours&&!cached} freshness={freshness} hoursLabel={saveCopy.hours} hours={cached?minutesLabel(cached.recorded):completeHours?minutesLabel(recorded):undefined}
  earnings={showPersonalPay(personalRate)?{label:estimatedLabel,value:estimate===undefined?undefined:new Intl.NumberFormat(i18n.resolvedLanguage||i18n.language,{style:'currency',currency:'PLN'}).format(estimate/100),...(cached?{cachedLabel:t('personalPay.cachedHours') }:{})}:undefined}
  shiftsLabel={t('dashboard.statShifts')} shifts={cached?cached.shifts:completeHours?monthly.length:undefined}
  pendingLabel={t('workflow.worker.pendingStatus')} pending={cached?cached.pending:completeHours?pendingCount:undefined}
  disputesLabel={t('workflow.dispute.eyebrow')} disputes={cached?cached.disputes:completeHours?disputeCount:undefined}/>
 {partial&&completeHours&&!cached&&<p role="status" className="muted-copy">{c.stale}</p>}
 {enableTeam&&<div className="form-actions worker-home-absence"><button className="button button--outline button--small" type="button" data-tour-element="absence-send" onClick={()=>setAbsenceDay(selected)}><MessageCircleWarning size={16} aria-hidden="true"/>{t('workflow.absence.reportButton')}</button></div>}
 <section className="dashboard-panel worker-calendar-panel worker-hosted-calendar" aria-labelledby={heading} aria-busy={loading} data-tour-element="home-calendar">
  <div className="panel-heading">
   <div><span className="eyebrow">{c.heading}</span><h2 id={heading} aria-live="polite">{monthText}</h2></div>
   <div className="calendar-nav">
    <button type="button" className="text-button calendar-collapse-toggle" aria-expanded={!collapsed} onClick={()=>setCollapsed(x=>!x)} aria-label={t(collapsed?'workflow.calendar.expand':'workflow.calendar.collapse')}><span className="calendar-collapse-label">{t(collapsed?'workflow.calendar.expand':'workflow.calendar.collapse')}</span><span className="calendar-collapse-icon" aria-hidden="true">{collapsed?<ChevronDown size={16}/>:<ChevronUp size={16}/>}</span></button>
    <button type="button" className="icon-button" aria-label={t('workflow.calendar.previous')} onClick={()=>advance(-1)}>{'‹'}</button>
    <button type="button" className="icon-button" aria-label={t('workflow.calendar.next')} onClick={()=>advance(1)}>{'›'}</button>
   </div>
  </div>
  {!collapsed&&<><div className="worker-calendar" role="group" aria-label={monthText}>
   {weekdays.map(key=><span className="calendar-weekday" key={key}>{t('workflow.calendar.days.'+key)}</span>)}
   {Array.from({length:(month.getUTCDay()+6)%7},(_,i)=><span key={'blank-'+i} aria-hidden="true"/>)}
   {Array.from({length:count},(_,i)=>{
    const day=dateKey(new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth(),i+1,12))),entry=monthRecords.get(day)!;
    const prior=cached?.days[day],work=cached?(prior?.work??0):entry.shifts.length,absent=cached?!!prior?.absence:!!entry.absences.length,planned=cached?!!prior?.planned:!!entry.plans.length;
    const missingEnd=missingDays.has(day);
    const pendingDay=!cached&&ownReviews.some(r=>r.day===day&&r.state==='pending');
    const marks=shiftDayMarks(cached?[]:entry.shifts,()=>'',row=>row.source+'-'+row.id);
    const kind=[...marks.values()].some(mark=>mark.kind==='duplicate')?'duplicate':[...marks.values()].some(mark=>mark.kind==='overlap')?'overlap':'check';
    const shiftLabel=marks.size?shiftDayCopy(i18n.resolvedLanguage)[kind]:'';
    const name=[missingEnd?missingWords[0]:'',shiftLabel,marks.size?String(entry.shifts.length):'',pendingDay?reviewCopy(i18n.resolvedLanguage).pending:'',dateText.format(new Date(day+'T12:00:00Z')),work?c.work:'',absent?c.absence:'',planned?planLabel:''].filter(Boolean).join(', ');
    return <button key={day} type="button" className={'calendar-day worker-hosted-calendar__day'+(selected===day?' is-selected':'')+(today===day?' is-today':'')+(work?' has-work-record':'')+(absent?' has-reported-absence':'')+(missingEnd?' has-missing-clock-out':'')} aria-pressed={selected===day} aria-current={today===day?'date':undefined} aria-label={name} aria-controls={detail} onClick={()=>setSelected(day)}>
     <span>{i+1}</span><span className="worker-hosted-calendar__daymarks" aria-hidden="true">
      {missingEnd&&<i className="worker-hosted-calendar__mark worker-hosted-calendar__mark--missing-end"/>}
      {pendingDay&&<i className="worker-hosted-calendar__mark worker-hosted-calendar__mark--review"/>}
      {marks.size>0?<small className="shift-day-count" data-review={kind!=='check'||undefined}>{entry.shifts.length}</small>:work>0&&<i className="worker-hosted-calendar__mark worker-hosted-calendar__mark--shift"/>}
      {absent&&<i className="worker-hosted-calendar__mark worker-hosted-calendar__mark--absence"/>}
      {planned&&<i className="worker-hosted-calendar__mark worker-hosted-calendar__mark--planned"/>}
     </span>
    </button>;
   })}
  </div>
  <p className="worker-hosted-calendar__legend"><span><i className="worker-hosted-calendar__mark worker-hosted-calendar__mark--shift" aria-hidden="true"/>{c.work}</span><span><i className="worker-hosted-calendar__mark worker-hosted-calendar__mark--absence" aria-hidden="true"/>{c.absence}</span><span><i className="worker-hosted-calendar__mark worker-hosted-calendar__mark--planned" aria-hidden="true"/>{c.scheduledLegend}</span>{missingDays.size>0&&<span><i className="worker-hosted-calendar__mark worker-hosted-calendar__mark--missing-end" aria-hidden="true"/>{missingWords[0]}</span>}</p></>}
 </section>
 {missingDays.size>0&&!dayMissing.length&&<div className="form-actions">
  {[...missingDays.keys()].slice(0,3).map(day=><button type="button" className="button button--outline button--small" key={day}
   onClick={()=>{setMonth(monthOf(day));setSelected(day)}}>{missingWords[0]} · {dateText.format(new Date(day+'T12:00:00Z'))}</button>)}
 </div>}
 {enableTeam&&<WorkerTemplateShortcuts key={orgShortcutKey} scope={orgShortcutKey} organizationId={organizationId} templates={templates} canApply={!cached&&!loading&&!partial&&assignment.state==='ready'} loading={loading} showEmpty={!!team} hideFloat={!!(entry||absenceDay||templateOpen)} onApply={openShift} onAdd={()=>setTemplateOpen(true)}/>}

 <section className="dashboard-panel worker-day-panel" aria-labelledby={detail+'-heading'} aria-busy={loading}>
  <div id={detail} className="worker-selected-day worker-hosted-calendar__detail" aria-live="polite">
   <div className="worker-selected-day-heading"><div><span className="eyebrow">{t('workflow.worker.dayInfoTitle')}</span><h3 id={detail+'-heading'}>{dateText.format(new Date(selected+'T12:00:00Z'))}</h3></div>
    <div className="form-actions">
     <button type="button" className="button button--primary button--small" disabled={!!cached||loading||partial||assignment.state!=='ready'} onClick={()=>openShift()}><Plus size={15} aria-hidden="true"/>{t('workflow.worker.recordForDate')}</button>
     {!cached&&!!(detailRecords.shifts.length||dayReviews.length)&&<Link className="button button--quiet button--small" to={root+'/timecards?month='+selected.slice(0,7)+'&date='+selected}>{t('workflow.history.open')}</Link>}
    </div>
   </div>
   {!loading&&assignment.state!=='ready'&&(assignment.state==='disabled'&&assignment.sites.some(s=>s.disabledReason)?<ul className="notice-box">{assignment.sites.map(s=><li key={s.id}><strong>{s.name}</strong>: {s.disabledReason==='attendance'?modeCopy.leader:s.disabledReason==='nfc'?modeCopy.nfc:s.disabledReason==='unset'?modeCopy.unset:shiftCopy.disabled}</li>)}</ul>:<p className="muted-copy">{shiftCopy[assignment.state]}</p>)}
   {saved&&<p role="status">{t('timecards.saved')}</p>}
   {reviewPending===selected&&<p role="status">{shiftCopy.requestSent}</p>}
   {connectedSaved?.day===selected&&<p role="status">{saveCopy.recorded+' · '+t('factoryHours.needs-review')+(connectedSaved.state==='provisional'?'. '+saveCopy.estimate:'')}</p>}
   {!cached&&!loading&&!dayMissing.length&&!dayReviews.length&&!detailRecords.shifts.length&&!detailRecords.absences.length&&!detailRecords.plans.length&&!partial&&completeHours&&(!enableTeam||!!team&&teamError==='')&&<p>{c.empty}</p>}
   <MissingNfcEndPanel org={organizationId} agency={false} rows={dayMissing} refresh={refreshMissingEnds}/>
   {cached?<div className="notice-box worker-cache-day"><strong>{cacheWords.readonly}</strong>
    {cachedDay?.times.map((row,index)=><p key={index}>{row.start}–{row.end}</p>)}
    {cachedDay?.absence&&<p>{c.absence}</p>}{cachedDay?.planned&&<p>{planLabel}</p>}
    <small>{cacheWords.wait}</small>
   </div>:<><WorkerReviewRequests organizationId={organizationId} requests={dayReviews}/>
   <WorkerShiftRows organizationId={organizationId} groups={detailRecords.shifts.length?[{day:selected,shifts:detailRecords.shifts}]:[]}/>
   {detailRecords.absences.map(a=><p key={a.id}>{c.absence}{a.site?' · '+a.site:''}{a.to!==a.from?' · '+a.from+' – '+a.to:''}</p>)}
   {detailRecords.plans.map(p=><p key={p.id}>{planLabel} · {p.start} - {p.end}{p.site?' · '+p.site:''}</p>)}</>}
  </div>
  {loading&&<p role="status">{c.loadingHours}</p>}
  {issues.length>0&&<div role="status" className="notice-box"><strong>{diagnostics.heading}</strong><ul>{issues.map(({source,failure,cached})=><li key={source}>{diagnostics.line(source,failure,cached)}</li>)}</ul></div>}
  <button type="button" className="button button--outline" disabled={loading} onClick={()=>{sharedFactory?.invalidate();refresh(n=>n+1);if(enableTeam)refreshTeam()}}>{t('timecards.refresh')}</button>
 </section>
 </div>
 {templateOpen&&<WorkerTemplateDrawer organizationId={organizationId} onClose={()=>setTemplateOpen(false)}/>}
 {entry&&<WorkerQuickShift organizationId={organizationId} {...entry} onClose={()=>setEntry(undefined)} onSaved={(day,pending,connectedState)=>{setSelected(day);setMonth(monthOf(day));setSaved(!pending&&!connectedState);setReviewPending(pending?day:undefined);setConnectedSaved(connectedState?{day,state:connectedState}:undefined);setEntry(undefined)}}/>}
 {absenceDay&&<RightDrawer eyebrow={t('workflow.absence.eyebrow')} title={t('workflow.absence.reportTitle')} titleId={absenceHeading} onClose={()=>setAbsenceDay(undefined)}>
  <TeamPanel organizationId={organizationId} section="absence" initialDay={absenceDay} compact/>
 </RightDrawer>}
 </>;
}

