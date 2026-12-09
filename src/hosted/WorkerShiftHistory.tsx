import {readWithRetry} from './retry-read';
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {Link,useLocation,useSearchParams} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {timecardCall,parseTimecards,minutesLabel,type TimecardContext,type ShiftData} from './timecards';
import {factoryHoursCall,parseFactoryHours,type FactoryHoursContext} from './factory-timecards';
import {useTeam} from './team-workflow';
import {workerCalendarCopy} from './worker-calendar-copy';
import {workerShiftCopy} from './worker-shift-copy';
import {workerSaveStatus} from './worker-save-status';
import {approvedCalendarShifts,calendarDate,workerCalendarRecords,workerRecordedUnconfirmedMinutes} from './worker-calendar-data';
import {workerHistoryDays,workerHistoryMonth} from './worker-shift-history';
import {NfcTapDetails} from './NfcTapDetails';
import {WorkerShiftRows} from './WorkerShiftRows';
import {WorkerReviewRequests} from './WorkerReviewRequests';
import '../styles/worker-history-hosted.css';

type Revision={revision:number;reason:string;data:ShiftData};
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function WorkerShiftHistory({organizationId,membershipId,enableInternal=true,enableFactory=true,enableTeam=true}:{
 organizationId:string;membershipId:string;enableInternal?:boolean;enableFactory?:boolean;enableTeam?:boolean;
}){
 const {t,i18n}=useTranslation(),calendar=workerCalendarCopy(i18n.language),shift=workerShiftCopy(i18n.language);
 const [params,setParams]=useSearchParams(),{hash}=useLocation();
 const _month=params.get('month'),month=workerHistoryMonth(_month)?_month:today().slice(0,7);
 const _day=params.get('date'),focusDay=calendarDate(_day)&&_day.startsWith(month+'-')?_day:undefined;
 const anchor=useId(),focus=useRef<HTMLElement|null>(null),historyController=useRef<AbortController|null>(null);
 const [revision,refresh]=useState(0),[loading,setLoading]=useState(true),[partial,setPartial]=useState(false);
 const [internal,I]=useState<TimecardContext>(),[factory,F]=useState<FactoryHoursContext>();
 const {value:teamValue,error:teamError,refresh:refreshTeam}=useTeam(organizationId);
 const team=enableTeam&&teamValue?.membershipId===membershipId&&teamValue.role==='worker'?teamValue:undefined;
 const waiting=loading||(enableTeam&&!team&&teamError==='loading');
 const incomplete=partial||(enableTeam&&!team&&teamError!=='loading');
 const [history,H]=useState<{shiftId:string;state:'loading'|'ready'|'failed';rows?:Revision[]}>();
 const root='/workspace/'+organizationId;
 useEffect(()=>{
  const ctl=new AbortController();
  const exact=<T extends {organizationId:string;membershipId:string;role:string},>(v:T)=>{
   if(v.organizationId!==organizationId||v.membershipId!==membershipId||v.role!=='worker')throw Error('unavailable');
   return v;
  };
  setLoading(true);setPartial(false);I(undefined);F(undefined);
  void Promise.allSettled([
   enableInternal?readWithRetry(signal=>timecardCall(organizationId,'context',undefined,signal),ctl.signal).then(v=>exact(parseTimecards(v,organizationId))):Promise.resolve(undefined),
   enableFactory?readWithRetry(signal=>factoryHoursCall(organizationId,'context',undefined,signal),ctl.signal).then(v=>exact(parseFactoryHours(v,organizationId))):Promise.resolve(undefined),
  ]).then(([a,b])=>{
   if(ctl.signal.aborted)return;
   if(a.status==='fulfilled')I(a.value);
   if(b.status==='fulfilled')F(b.value);
   setPartial(a.status==='rejected'||b.status==='rejected');setLoading(false);
  });
  return()=>ctl.abort();
 },[organizationId,membershipId,revision,enableInternal,enableFactory]);

 useEffect(()=>()=>historyController.current?.abort(),[organizationId,membershipId]);
 useEffect(()=>{
  const update=()=>refresh(n=>n+1);
  window.addEventListener('timeax-timecards-changed',update);
  return()=>{window.removeEventListener('timeax-timecards-changed',update)};
 },[]);
 useEffect(()=>{
  if(!waiting&&focusDay&&!hash.startsWith('#factory-shift-')&&focus.current){focus.current.focus({preventScroll:true});focus.current.scrollIntoView({block:'nearest'})}
 },[focusDay,waiting,hash]);
 const records=useMemo(()=>workerCalendarRecords({organizationId,membershipId,internal,factory,team}),[organizationId,membershipId,internal,factory,team]);
 const days=workerHistoryDays(month,records);
 function selectMonth(next:string){
  if(!workerHistoryMonth(next))return;
  historyController.current?.abort();H(undefined);
  const q=new URLSearchParams(params);q.set('month',next);q.delete('date');setParams(q);
 }
 function moveMonth(delta:number){
  const date=new Date(month+'-01T12:00:00Z');date.setUTCMonth(date.getUTCMonth()+delta);selectMonth(date.toISOString().slice(0,7));
 }
 async function showHistory(id:string){
  historyController.current?.abort();if(history?.shiftId===id){H(undefined);return}
  const ctrl=new AbortController();historyController.current=ctrl;H({shiftId:id,state:'loading'});
  try{
   const result=await timecardCall(organizationId,'history/'+id,undefined,ctrl.signal) as {revisions?:Revision[]};
   const rows=result?.revisions;
   if(!Array.isArray(rows)||rows.some(r=>!Number.isSafeInteger(r?.revision)||r.revision<1||
    typeof r.reason!=='string'||!calendarDate(r.data?.localDate)||typeof r.data.startTime!=='string'||typeof r.data.endTime!=='string'))throw Error();
   if(!ctrl.signal.aborted)H({shiftId:id,state:'ready',rows:[...rows].sort((a,b)=>b.revision-a.revision)});
  }catch{if(!ctrl.signal.aborted)H({shiftId:id,state:'failed'})}
 }
 const reviews=(internal?.organizationId===organizationId&&internal.membershipId===membershipId?internal?.reviewRequests??[]:[]).filter(r=>r.day.startsWith(month));
 const historyShifts=days.flatMap(d=>d.shifts);
 const paid=approvedCalendarShifts(historyShifts).reduce((sum,row)=>sum+row.data.paidMinutes,0),recorded=workerRecordedUnconfirmedMinutes(historyShifts);
 return <section className="dashboard-panel worker-history-hosted" aria-labelledby={anchor} aria-busy={waiting}>
  <div className="panel-heading"><h2 id={anchor}>{t('workflow.history.open')}</h2>
   <div className="form-actions">
    <Link className="button button--outline button--small" to={root}>{shift.back}</Link>
   </div>
  </div>
  <div className="worker-history-hosted__controls">
   <button className="icon-button" type="button" aria-label={t('workflow.calendar.previous')} onClick={()=>moveMonth(-1)}><ChevronLeft size={18} aria-hidden="true"/></button>
   <label className="field-label"><span>{t('exports.periodMonth')}</span><input type="month" value={month} onChange={e=>selectMonth(e.target.value)}/></label>
   <button className="icon-button" type="button" aria-label={t('workflow.calendar.next')} onClick={()=>moveMonth(1)}><ChevronRight size={18} aria-hidden="true"/></button>
  </div>
  {waiting&&<p role="status">{t('timecards.checking')}</p>}
  {incomplete&&<p role="status">{calendar.partial}</p>}
  {!waiting&&!incomplete&&!days.length&&!reviews.length&&<p>{shift.monthEmpty}</p>}
  {!!days.length&&<p className="muted-copy">{t('workflow.calendar.periodHours',{hours:minutesLabel(paid)})}</p>}
  {recorded>0&&<p className="muted-copy">{workerSaveStatus(i18n.resolvedLanguage||i18n.language).unsettled}: {minutesLabel(recorded)}</p>}
  {days.length>0&&<WorkerShiftRows organizationId={organizationId} focusDay={focusDay} focusRef={element=>{focus.current=element}} groups={days.map(d=>({...d,notes:d.absences.length||d.plans.length?<>
   {d.absences.map(absence=><p className="inline-notice" key={absence.id}>{calendar.absence}{absence.site?' · '+absence.site:''}</p>)}
   {d.plans.map(plan=><p className="inline-notice" key={plan.id}>{t('team.planned')}:  {plan.start} – {plan.end}{plan.site?' · '+plan.site:''}</p>)}
  </>:undefined}))} revisionDetails={row=>row.source==='internal'&&<><button className="button button--outline button--small" type="button" aria-expanded={history?.shiftId===row.id} onClick={()=>void showHistory(row.id)}>{t('timecards.history')}</button>
    {history?.shiftId===row.id&&<div className="worker-history-hosted__revisions" aria-live="polite">
     {history.state!=='ready'?<p>{t('timecards.'+(history.state==='loading'?'checking':'unavailable'))}</p>:history.rows?.map(v=><div key={v.revision}><p>{t('timecards.version')} {v.revision}: {v.data.localDate} · {v.data.startTime}–{v.data.endTime} · {v.reason==='created'?t('timecards.created'):v.reason}</p><NfcTapDetails data={v.data}/></div>)}
    </div>}
   </>}/>}
  <WorkerReviewRequests organizationId={organizationId} requests={reviews}/>
  <button className="button button--outline" type="button" disabled={waiting} onClick={()=>{refresh(n=>n+1);if(enableTeam)refreshTeam()}}>{t('timecards.refresh')}</button>
 </section>;
}
