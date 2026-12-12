import {useWorkspaceBootPending} from "./HostedLoading";
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {Link,useLocation,useSearchParams} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {timecardCall,minutesLabel,type ShiftData} from './timecards';
import {workerShiftPage,type WorkerShiftPage} from './worker-shift-page';
import {workerCalendarCopy} from './worker-calendar-copy';
import {workerShiftCopy} from './worker-shift-copy';
import {workerSaveStatus} from './worker-save-status';
import {calendarDate} from './worker-calendar-data';
import {workerHistoryDays,workerHistoryMonth} from './worker-shift-history';
import {NfcTapDetails} from './NfcTapDetails';
import {WorkerShiftRows} from './WorkerShiftRows';
import {WorkerReviewRequests} from './WorkerReviewRequests';
import {TemporaryReadError} from './retry-read';
import '../styles/worker-history-hosted.css';

const pageCopy={
 en:{previous:'Previous 10 shifts',next:'Next 10 shifts'},
 pl:{previous:'Poprzednie 10 zmian',next:'Następne 10 zmian'},
 ru:{previous:'Предыдущие 10 смен',next:'Следующие 10 смен'},
 uk:{previous:'Попередні 10 змін',next:'Наступні 10 змін'},
};
type Revision={revision:number;reason:string;data:ShiftData};
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function WorkerShiftHistory({organizationId,membershipId,enableInternal=true,enableFactory=true}:{
 organizationId:string;membershipId:string;enableInternal?:boolean;enableFactory?:boolean;
}){
 const {t,i18n}=useTranslation(),calendar=workerCalendarCopy(i18n.language),shift=workerShiftCopy(i18n.language);
 const [params,setParams]=useSearchParams(),{hash}=useLocation();
 const _month=params.get('month'),month=workerHistoryMonth(_month)?_month:today().slice(0,7);
 const _day=params.get('date'),focusDay=calendarDate(_day)&&_day.startsWith(month+'-')?_day:undefined;
 const queryPage=params.get('page'),explicitPage=typeof queryPage==='string'&&/^[1-9][0-9]{0,3}$/.test(queryPage);
 const requestedPage=explicitPage?Number(queryPage):1;
 const focusShift=hash.match(/^#factory-shift-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/)?.[1];
 const totalsKey=JSON.stringify([organizationId,membershipId,month,enableInternal,enableFactory]);
 const pageKey=JSON.stringify([totalsKey,requestedPage,explicitPage,focusDay,focusShift]);
 const words=pageCopy[(i18n.resolvedLanguage??i18n.language??'en').split('-')[0] as keyof typeof pageCopy]??pageCopy.en;
 const anchor=useId(),focus=useRef<HTMLElement|null>(null),historyController=useRef<AbortController|null>(null);
 const [revision,refresh]=useState(0),[loading,setLoading]=useState(true),[partial,setPartial]=useState(false);
 const [pageData,setPageData]=useState<{key:string;totalsKey:string;value:WorkerShiftPage}>();
 const ownPage=pageData?.key===pageKey?pageData.value:undefined;
 const waiting=loading,incomplete=partial;
 useWorkspaceBootPending(loading);
 const [history,H]=useState<{shiftId:string;state:'loading'|'ready'|'failed';rows?:Revision[]}>();
 const root='/workspace/'+organizationId;
 useEffect(()=>{
  if(!enableInternal&&!enableFactory){setLoading(false);setPartial(false);setPageData(undefined);return}
  const ctl=new AbortController();setLoading(true);setPartial(false);
  void workerShiftPage(organizationId,membershipId,{month,page:requestedPage,includeInternal:enableInternal,includeFactory:enableFactory,
    ...(!explicitPage&&focusDay?{focusDay}:{}),...(!explicitPage&&focusShift?{focusShift}:{})},ctl.signal)
   .then(data=>{if(!ctl.signal.aborted)setPageData({key:pageKey,totalsKey,value:data})},error=>{if(!ctl.signal.aborted){
    if(!(error instanceof TemporaryReadError||error instanceof TypeError))setPageData(undefined);
    setPartial(true);
   }})
   .finally(()=>{if(!ctl.signal.aborted)setLoading(false)});
  return()=>ctl.abort();
 },[organizationId,membershipId,revision,enableInternal,enableFactory,month,focusDay,focusShift,explicitPage,requestedPage,pageKey,totalsKey]);

 useEffect(()=>()=>historyController.current?.abort(),[organizationId,membershipId]);
 useEffect(()=>{
  const update=()=>refresh(n=>n+1);
  window.addEventListener('timeax-timecards-changed',update);
  return()=>{window.removeEventListener('timeax-timecards-changed',update)};
 },[]);
 useEffect(()=>{
  if(!waiting&&focusDay&&!hash.startsWith('#factory-shift-')&&focus.current){focus.current.focus({preventScroll:true});focus.current.scrollIntoView({block:'nearest'})}
 },[focusDay,waiting,hash]);
 const days=useMemo(()=>workerHistoryDays(month,{shifts:ownPage?.shifts??[]}),[month,ownPage]);
 function selectMonth(next:string){
  if(!workerHistoryMonth(next))return;
  historyController.current?.abort();H(undefined);
  const q=new URLSearchParams(params);q.set('month',next);q.delete('date');q.delete('page');setParams(q);
 }
 function movePage(next:number){
  if(!ownPage||next<1||next>ownPage.pageCount)return;
  historyController.current?.abort();H(undefined);
  const q=new URLSearchParams(params);q.set('month',month);q.set('page',String(next));q.delete('date');setParams(q);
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
 const reviews=ownPage?.reviewRequests??[];
 const totals=pageData?.totalsKey===totalsKey?pageData.value.totals:undefined;
 const {recorded,confirmed,estimated}=totals??{recorded:0,confirmed:0,estimated:0};
 const saveCopy=workerSaveStatus(i18n.resolvedLanguage||i18n.language);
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
  {incomplete&&<p role="status">{ownPage?calendar.stale+' ':''}{calendar.partial}</p>}
  {!waiting&&!incomplete&&!days.length&&!reviews.length&&<p>{shift.monthEmpty}</p>}
  {totals&&<p className="muted-copy">{saveCopy.hours}: {minutesLabel(recorded)}{estimated>0&&(' · '+saveCopy.estimated+': '+minutesLabel(estimated))}{recorded!==confirmed&&(' · '+saveCopy.confirmed+': '+minutesLabel(confirmed))}</p>}
  {days.length>0&&<WorkerShiftRows organizationId={organizationId} focusDay={focusDay} focusRef={element=>{focus.current=element}} groups={days} revisionDetails={row=>row.source==='internal'&&<><button className="button button--outline button--small" type="button" aria-expanded={history?.shiftId===row.id} onClick={()=>void showHistory(row.id)}>{t('timecards.history')}</button>
    {history?.shiftId===row.id&&<div className="worker-history-hosted__revisions" aria-live="polite">
     {history.state!=='ready'?<p>{t('timecards.'+(history.state==='loading'?'checking':'unavailable'))}</p>:history.rows?.map(v=><div key={v.revision}><p>{t('timecards.version')} {v.revision}: {v.data.localDate} · {v.data.startTime}–{v.data.endTime} · {v.reason==='created'?t('timecards.created'):v.reason}</p><NfcTapDetails data={v.data}/></div>)}
    </div>}
   </>}/>}
  {ownPage&&ownPage.pageCount>1&&<nav aria-label={t('workflow.history.open')} className="worker-history-hosted__controls">
   <button type="button" className="button button--outline button--small" aria-label={words.previous} disabled={waiting||ownPage.page<=1} onClick={()=>movePage(ownPage.page-1)}><ChevronLeft size={16} aria-hidden="true"/></button>
   <span role="status">{ownPage.page} / {ownPage.pageCount}</span>
   <button type="button" className="button button--outline button--small" aria-label={words.next} disabled={waiting||ownPage.page>=ownPage.pageCount} onClick={()=>movePage(ownPage.page+1)}><ChevronRight size={16} aria-hidden="true"/></button>
  </nav>}
  <WorkerReviewRequests organizationId={organizationId} requests={reviews}/>
  <button className="button button--outline" type="button" disabled={waiting} onClick={()=>refresh(n=>n+1)}>{t('timecards.refresh')}</button>
 </section>;
}
