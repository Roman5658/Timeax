import {confirmedShiftCancellation,staffCancelCopy,StaffShiftCancel} from './StaffShiftCancel';
import {useEffect,useId,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {factoryHoursCall,type FactoryHoursContext} from './factory-timecards';
import {readForemanHoursContext} from './foreman-hours-context';
import {factoryMonthBounds} from './factory-monthly-report';
import {buildFactoryStaffMonthlyReport} from './factory-staff-monthly-report';
import type {FactoryMonthlyReport} from './timecard-document';
import {connectedTimeCopy} from './connected-time-copy';
import {factoryMonthlyCopy} from './factory-monthly-copy';
import {useNavigate} from 'react-router-dom';
import {useOpenForemanAttendance} from './ForemanAttendanceDialog';
import {needsForemanReview} from './factory-worker-notice-domain';
import {ForemanShiftInlineEditor} from './ForemanShiftInlineEditor';
import {ForemanScopedTimesheetSend} from './LeaderTimesheetSend';
import {foremanSendManifest,selectForemanSendRows} from './foreman-timesheet-selection';
import {TimecardReportDrawer} from './TimecardReportDrawer';
import {warsawTeamDay} from './team-communication';
import './foreman-timesheet-preview.css';

const copies={
 ru:{agency:'Агентство',workers:'Выбрать работников',allWorkers:'Все работники',selected:'Выбрано',limit:'Можно выбрать до 100 работников или показать всех.',choose:'Чтобы отправить табель, выбери площадку и агентство.',hint:'Здесь смены твоих работников. Таблица и Excel используют одни фильтры. В агентство отправятся только готовые к отправке смены из выбранного периода и списка работников.',sent:'Табель отправлен. Смены',changed:'Табель изменился. Проверь обновлённые строки перед повтором.',refresh:'Не удалось обновить табель. Обнови данные перед следующей правкой.',prompt:'Запрос работника'},
 pl:{agency:'Agencja',workers:'Wybierz pracowników',allWorkers:'Wszyscy pracownicy',selected:'Wybrano',limit:'Możesz wybrać do 100 pracowników lub wyświetlić wszystkich.',choose:'Aby wysłać ewidencję, wybierz lokalizację i agencję.',hint:'Tu są zmiany Twoich pracowników. Tabela i Excel używają tych samych filtrów. Do agencji trafią tylko gotowe do wysłania zmiany z wybranego okresu i listy pracowników.',sent:'Ewidencja została wysłana. Zmiany',changed:'Ewidencja się zmieniła. Sprawdź odświeżone wpisy przed ponowną próbą.',refresh:'Nie udało się odświeżyć ewidencji. Odśwież dane przed kolejną zmianą.',prompt:'Prośba pracownika'},
 uk:{agency:'Агенція',workers:'Вибрати працівників',allWorkers:'Усі працівники',selected:'Вибрано',limit:'Можна вибрати до 100 працівників або показати всіх.',choose:'Щоб надіслати табель, вибери майданчик і агенцію.',hint:'Тут зміни твоїх працівників. Таблиця та Excel використовують однакові фільтри. До агенції надійдуть лише готові зміни за вибраний період та для вибраних працівників.',sent:'Табель надіслано. Зміни',changed:'Табель змінився. Перевір оновлені записи перед повтором.',refresh:'Не вдалося оновити табель. Онови дані перед наступною правкою.',prompt:'Запит працівника'},
 en:{agency:'Agency',workers:'Choose workers',allWorkers:'All workers',selected:'Selected',limit:'Choose up to 100 workers or show everyone.',choose:'To send a timesheet, choose a worksite and agency.',hint:'These are your workers’ shifts. The table and Excel use the same filters. Only ready-to-send shifts in the selected period and worker list go to the agency.',sent:'Timesheet sent. Shifts',changed:'The timesheet has changed. Check the refreshed rows before trying again.',refresh:'Could not refresh the timesheet. Refresh the data before editing again.',prompt:'Worker request'},
} as const;
const recipientSelectionCopy={
 pl:{label:'Wysyłka ewidencji',agency:'Wybierz agencję, do której chcesz wysłać ewidencję.',preview:'Wszystkie agencje (tylko podgląd)'},
 en:{label:'Send timesheet',agency:'Choose the agency that should receive this timesheet.',preview:'All agencies (preview only)'},
 ru:{label:'Отправка табеля',agency:'Выбери агентство, которому нужно отправить табель.',preview:'Все агентства (только просмотр)'},
 uk:{label:'Надсилання табеля',agency:'Вибери агентство, якому потрібно надіслати табель.',preview:'Усі агентства (лише перегляд)'},
} as const;
const assignmentError={
 ru:'Не удалось сохранить: это время вне периода назначения работника на площадку. Проверь дату и часы.',
 pl:'Nie zapisano zmiany: te godziny wykraczają poza okres przypisania pracownika do zakładu. Sprawdź datę i godziny.',
 uk:'Не вдалося зберегти зміну: цей час поза періодом призначення працівника на майданчик. Перевір дату й години.',
 en:'The shift was not saved: these hours fall outside the worker’s assignment at this worksite. Check the date and times.'
} as const;
const hoursChoiceCopy={
 pl:{legend:'Które godziny wpisać do ewidencji?',nfc:'Odczyt NFC',foreman:'Wpis brygadzisty',saved:'Wybrano godziny do ewidencji.'},
 ru:{legend:'Какие часы оставить в табеле?',nfc:'С карты',foreman:'От руководителя',saved:'Выбранное время сохранено в табеле.'},
 uk:{legend:'Які години залишити в табелі?',nfc:'З картки',foreman:'Від керівника',saved:'Вибраний час збережено в табелі.'},
 en:{legend:'Which hours should the timesheet use?',nfc:'NFC scan',foreman:'Foreman entry',saved:'The selected hours were saved to the timesheet.'},
} as const;
const shiftUUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

export function ForemanTimesheetPreview({initial,siteId,workerId,initialMonth,initialReturn,label,onClose}:{
 initial:FactoryHoursContext;siteId:string;workerId:string;initialMonth:string;initialReturn?:import('./factory-timecards').ReturnedFactoryReceipt;label:(id:string)=>string;onClose:(changed:boolean,sentMessage?:string)=>void;
}){
 const navigate=useNavigate(),openAttendance=useOpenForemanAttendance();
 const {t,i18n}=useTranslation(),tt=(k:string)=>t('timecards.'+k),tx=(k:string)=>t('factoryHours.'+k);
 const lang=i18n.resolvedLanguage||'pl',c=copies[lang.split('-')[0] as keyof typeof copies]??copies.en;
 const recipientCopy=recipientSelectionCopy[lang.split('-')[0] as keyof typeof recipientSelectionCopy]??recipientSelectionCopy.en;
 const choiceCopy=hoursChoiceCopy[lang.split('-')[0] as keyof typeof hoursChoiceCopy]??hoursChoiceCopy.en;
 const org=initial.organizationId,member=initial.membershipId,affected=useRef(false),pending=useRef(false);
 const [context,load]=useState(initial),[month,M]=useState(initialMonth),[site,S]=useState(siteId),[agency,A]=useState(initialReturn?.agencyId??'');
 const [selection,W]=useState<string[]|null>(workerId?[workerId]:null),[query,Q]=useState(''),[from,F]=useState(initialReturn?.dateFrom??''),[to,T]=useState(initialReturn?.dateTo.startsWith(initialMonth+'-')?initialReturn.dateTo:'');
 const [editing,E]=useState<string>(),[busy,B]=useState(false),[stale,U]=useState(false),[denied,X]=useState(false),[message,H]=useState<{text:string;error?:true;send?:true;correction?:true}>(),[now,N]=useState(Date.now);
 const editorArea=useId(),recipientNotice=useId(),nowDay=warsawTeamDay(),monthValue=factoryMonthBounds(month)?month:nowDay.slice(0,7);
 const bounds=factoryMonthBounds(monthValue)!;
 const range={from:from&&from>=bounds.from&&from<=bounds.to?from:bounds.from,to:to&&to>=bounds.from&&to<=bounds.to?to:bounds.to};
 const dateRangeValid=range.from<=range.to;
 const validSite=context.sites.some(s=>s.id===site&&s.factoryId===org)?site:'';
 const currentAgencies=context.agencies.filter(a=>!validSite||a.worksiteId===validSite);
 const agencyNames=new Map(currentAgencies.map(a=>[a.id,a.name]));
 for(const old of context.archive)if((!validSite||old.worksiteId===validSite)&&old.leaderMembershipId===member&&!agencyNames.has(old.agencyId))agencyNames.set(old.agencyId,old.snapshot.agencyName);
 const validAgency=agencyNames.has(agency)?agency:'';
 const activeRecipient=!!validSite&&currentAgencies.some(a=>a.worksiteId===validSite&&a.id===validAgency);
 const recipientMissing=!activeRecipient;
 const title=t('monthlyTimesheets.title');
 const options={role:'team_leader' as const,organizationId:org,membershipId:member,month:monthValue,title,siteId:validSite||undefined,agencyId:validAgency||undefined,range,resolveWorkerName:label};
 const contextMatchesMonth=context.scopeMonth===monthValue;
 const unfiltered=dateRangeValid&&contextMatchesMonth?buildFactoryStaffMonthlyReport(context,options):undefined;
 const people=new Map<string,string>();
 for(const a of context.assignments)if((!validSite||a.worksiteId===validSite)&&(!validAgency||a.agencyId===validAgency))people.set(a.membershipId,label(a.membershipId));
 for(const row of [...(unfiltered?.rows??[]),...(unfiltered?.provisionalRows??[])])if(!people.has(row.membershipId))people.set(row.membershipId,row.workerLabel?.name||label(row.membershipId));
 const chosen=selection?.filter(id=>people.has(id))??[];
 const finalReport=dateRangeValid&&contextMatchesMonth?(selection!==null?buildFactoryStaffMonthlyReport(context,{...options,workerMembershipIds:chosen}):unfiltered):undefined;
 const empty:FactoryMonthlyReport={source:'factory-monthly',status:'preview',organizationId:org,worksiteId:validSite,worksiteName:title,
  dateFrom:dateRangeValid?range.from:bounds.from,dateTo:dateRangeValid?range.to:bounds.to,timeZone:'Europe/Warsaw',paidMinutes:0,grossMinutes:0,rows:[],provisionalRows:[],checkedCount:0};
 const report=finalReport??empty,visible=new Map([...report.rows,...report.provisionalRows].map(row=>[row.id,row]));
 const byId=new Map(context.shifts.filter(s=>visible.get(s.id)?.revision===s.revision&&!s.sent).map(s=>[s.id,s]));
 const editShift=editing?byId.get(editing):undefined,editAssignment=editShift&&context.assignments.find(a=>a.worksiteId===editShift.worksite_id&&a.membershipId===editShift.membership_id&&a.agencyId===editShift.agency_id);
 const editingActive=!!editShift&&!!editAssignment;
 const sendTo=range.to>nowDay?nowDay:range.to;
 const scope=contextMatchesMonth&&dateRangeValid&&validSite&&validAgency&&range.from<=sendTo&&activeRecipient&&(selection===null||chosen.length>0)
  ?{worksiteId:validSite,agencyId:validAgency,dateFrom:range.from,dateTo:sendTo,...(chosen.length?{workerIds:[...chosen].sort()}:{})}:undefined;
 const scopeKey=scope?JSON.stringify(scope)+'/'+foremanSendManifest(selectForemanSendRows(context,scope,now).rows):'';
 const scopeRef=useRef(scopeKey);scopeRef.current=scopeKey;
 useEffect(()=>{const timer=setInterval(()=>{if(!document.hidden)N(Date.now())},10_000);return()=>clearInterval(timer)},[]);
 function changedScope(){
  E(undefined);H(undefined);Q('');
 }
 async function refresh(targetMonth=monthValue){
  try{
   const next=await readForemanHoursContext(org,member,targetMonth);
   load(next);N(Date.now());U(false);
  }catch(e){if(['denied','login'].includes((e as Error).message))X(true);U(true);}
 }
 async function retry(targetMonth=monthValue){
  if(pending.current)return;
  pending.current=true;B(true);
  try{await refresh(targetMonth)}finally{pending.current=false;B(false)}
 }
 async function write(action:'send'|'correct'|'review'|'presence-select-nfc'|'presence-select-foreman',body:Record<string,unknown>,rowsCount?:number){
  if(pending.current||stale)throw Error('unavailable');
  pending.current=true;B(true);H(undefined);affected.current=true;
  let refreshAfter=true,verifiedSend:string|undefined;
  try{
   const response=await factoryHoursCall(org,action,{...body,operationId:body.operationId??crypto.randomUUID()}) as {id?:string;state?:string;revision?:number;rowsCount?:number;selectedSource?:'nfc'|'foreman'};
   if(action==='send'){
    if(typeof response?.id!=='string'||!shiftUUID.test(response.id)||response.state!=='received'||response.rowsCount!==rowsCount)throw Error('uncertain');
    verifiedSend=c.sent+': '+rowsCount;
    refreshAfter=false;
   }else{
    const isChoice=action==='presence-select-nfc'||action==='presence-select-foreman';
    if(response?.id!==body.id||typeof body.revision!=='number'||response.revision!==body.revision+1||
     response.state!==(action==='review'||isChoice||action==='correct'&&byId.get(String(body.id))?.data.foremanRecorded===true?'ready':'needs-confirmation')||isChoice&&response.selectedSource!==(action==='presence-select-nfc'?'nfc':'foreman'))throw Error('uncertain');
    E(undefined);H({text:action==='correct'&&response.state==='needs-confirmation'?factoryMonthlyCopy(lang).workerCorrection:isChoice?choiceCopy.saved:tx('saved')});
   }
   affected.current=true;
   window.dispatchEvent(new Event('timeax-timecards-changed'));
  }catch(e){const kind=(e as Error).message;
   if(action==='correct'&&kind==='outside-assignment-period'){refreshAfter=false;H({text:assignmentError[lang.split('-')[0] as keyof typeof assignmentError]??assignmentError.en,error:true,correction:true});}
   else H({text:['conflict','unresolved'].includes(kind)?c.changed:kind==='period-closed'?tt('period-closed'):tt('uncertain'),error:true,...(action==='send'?{send:true}:action==='correct'?{correction:true}:{})});
  }
  finally{if(refreshAfter)await refresh();pending.current=false;B(false);if(verifiedSend)onClose(true,verifiedSend)}
 }
 useEffect(()=>{
  const updated=()=>{affected.current=true;void retry()};
  window.addEventListener('timeax-foreman-attendance-updated',updated);
  return()=>window.removeEventListener('timeax-foreman-attendance-updated',updated);
 },[org,member,monthValue]);
 function actions(id:string){
  const shift=byId.get(id);
  if(!shift)return null;
  const cancel=context.staffShiftCancel===true&&<StaffShiftCancel key={shift.id+':'+shift.revision}
   id={shift.id} worksiteId={shift.worksite_id} revision={shift.revision} disabled={busy||stale||editingActive}
   onCancel={async body=>{
    if(pending.current||stale)throw Error('uncertain');
    pending.current=true;B(true);H(undefined);
    try{
     await confirmedShiftCancellation(value=>factoryHoursCall(org,'staff-cancel',value,AbortSignal.timeout(12000)),body);
     affected.current=true;H({text:staffCancelCopy(lang).saved});await refresh();
    }finally{pending.current=false;B(false);}
   }}/>;
  const proposal=shift.data.nfcForemanProposal;
  if(proposal&&shift.data.nfcTaps&&[proposal.data?.startTime,proposal.data?.endTime,proposal.nfc?.startTime,proposal.nfc?.endTime].every(time=>typeof time==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(time))){
   const pick=(action:'presence-select-nfc'|'presence-select-foreman')=>void write(action,{worksiteId:shift.worksite_id,id:shift.id,revision:shift.revision});
   return <fieldset className="foreman-timesheet-row-actions foreman-timesheet-choice" disabled={busy||stale||editingActive}>
    <legend>{choiceCopy.legend}</legend>
    <button type="button" className="button button--outline button--small" onClick={()=>pick('presence-select-nfc')}>{choiceCopy.nfc}: {proposal.nfc.startTime}–{proposal.nfc.endTime}</button>
    <button type="button" className="button button--outline button--small" onClick={()=>pick('presence-select-foreman')}>{choiceCopy.foreman}: {proposal.data.startTime}–{proposal.data.endTime}</button>
   </fieldset>;
  }
  if(shift.data.nfcPresence==='pending')return <><button type="button" className="button button--outline button--small" disabled={busy||editingActive} onClick={()=>{
   const url='/workspace/'+org+'/factory-timecards?view=attendance&site='+shift.worksite_id+'&day='+shift.data.localDate+'#factory-attendance';
   if(!openAttendance?.(url)){onClose(affected.current);navigate(url);}
  }}>{t('nav.attendanceSheet')}</button>{cancel}</>;
  if(shift.reviewRequest&&shift.state==='needs-review')return <div className="foreman-timesheet-row-actions">
   <p>{c.prompt}: {shift.reviewRequest}</p>
   <button type="button" className="button button--outline button--small" disabled={busy||stale||editingActive} onClick={()=>{
    onClose(affected.current);
    const params=new URLSearchParams({view:'review',site:shift.worksite_id,worker:shift.membership_id,month:shift.data.localDate.slice(0,7)});
    navigate('/workspace/'+org+'/factory-timecards?'+params+'#factory-review-'+shift.id);
   }}>{tx('review')}</button>{cancel}
  </div>;
  const when=Date.parse(shift.data.endAt),finished=Number.isFinite(when)&&when<=now;
  const review=needsForemanReview(shift);
  const edit=shift.leaderCanCorrect===true;
  if(!review&&!edit&&!shift.reviewRequest)return cancel;
  const copy=connectedTimeCopy(lang);
  return <div className="foreman-timesheet-row-actions">
   {shift.reviewRequest&&<p>{c.prompt}: {shift.reviewRequest}</p>}
   {review&&<><button type="button" className="button button--outline button--small" disabled={busy||stale||editingActive||!finished} onClick={()=>{
    if(!(Date.parse(shift.data.endAt)<=Date.now())||shift.tentative===true&&!window.confirm(copy.verifyPrompt))return;
    void write('review',{worksiteId:shift.worksite_id,id:shift.id,revision:shift.revision,...(shift.tentative===true?{confirmed:true}:{})});
   }}>{shift.tentative===true?copy.verifyActual:tx('review')}</button>{!finished&&<small>{copy.reviewAfterEnd}</small>}</>}
   {edit&&<button type="button" className="button button--outline button--small" disabled={busy||stale||editingActive} onClick={()=>{
    E(id);H(undefined);requestAnimationFrame(()=>document.getElementById(editorArea)?.scrollIntoView({block:'nearest'}));
   }}>{tt('edit')}</button>}{cancel}
  </div>;
 }
 const controlsDisabled=busy||editingActive;
 const filteredPeople=[...people].filter(([,name])=>name.toLocaleLowerCase(lang).includes(query.trim().toLocaleLowerCase(lang))).sort((a,b)=>a[1].localeCompare(b[1],lang));
 if(denied)return <TimecardReportDrawer scopeManaged title={title} snapshot={empty} onClose={()=>onClose(true)} filters={<p role="alert">{tt('denied')}</p>}/>;
 return <TimecardReportDrawer scopeManaged title={title} snapshot={report} onClose={()=>onClose(affected.current)}
  actionBusy={busy} exportWaiting={stale||editingActive||!contextMatchesMonth}
  renderRowActions={row=>actions(row.id)} renderProvisionalActions={actions}
  filters={<section className="foreman-timesheet-controls">
   {recipientMissing&&<p id={recipientNotice} className="foreman-recipient-notice" role="status">
    <strong>{recipientCopy.label}</strong><span>{validSite?recipientCopy.agency:c.choose}</span>
   </p>}
   <p>{c.hint}</p>
   <div className="timecards-pair">
    <label className="field-label">{tt('site')}<select value={validSite} aria-describedby={!validSite?recipientNotice:undefined} disabled={controlsDisabled} onChange={e=>{S(e.target.value);A('');changedScope()}}><option value="">{t('common.all')}</option>{context.sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <label className="field-label">{c.agency}<select value={validAgency} aria-describedby={recipientMissing?recipientNotice:undefined} disabled={controlsDisabled} onChange={e=>{A(e.target.value);changedScope()}}><option value="">{recipientCopy.preview}</option>{[...agencyNames].sort((a,b)=>a[1].localeCompare(b[1],lang)).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    <label className="field-label">{t('exports.periodMonth')}<input type="month" value={monthValue} disabled={controlsDisabled} onChange={e=>{const target=e.target.value;if(target!==monthValue&&factoryMonthBounds(target)){M(target);F('');T('');changedScope();void retry(target)}}}/></label>
   </div>
   <div className="timecards-pair">
    <label className="field-label">{tt('from')}<input type="date" min={bounds.from} max={range.to} value={range.from} disabled={controlsDisabled} onChange={e=>{F(e.target.value);changedScope()}}/></label>
    <label className="field-label">{tt('to')}<input type="date" min={range.from} max={bounds.to} value={range.to} disabled={controlsDisabled} onChange={e=>{T(e.target.value);changedScope()}}/></label>
   </div>
   <details className="notice-box">
    <summary>{c.workers} · {selection!==null?c.selected+' '+chosen.length:c.allWorkers}</summary>
    <div className="form-actions"><label className="field-label">{c.workers}<input type="search" value={query} onChange={e=>Q(e.target.value)}/></label>
     <button type="button" className="button button--outline" disabled={controlsDisabled||selection===null} onClick={()=>{W(null);H(undefined)}}>{c.allWorkers}</button></div>
    <fieldset className="foreman-timesheet-workers" disabled={controlsDisabled}><legend className="sr-only">{c.workers}</legend>{filteredPeople.map(([id,name])=><label key={id} className="timecards-check">
     <input type="checkbox" checked={chosen.includes(id)} disabled={!chosen.includes(id)&&chosen.length>=100} onChange={e=>{W(e.target.checked?[...chosen,id]:chosen.filter(x=>x!==id));H(undefined)}}/>{name}
    </label>)}</fieldset>
    {chosen.length>=100&&<p>{c.limit}</p>}
   </details>
   {message&&!message.send&&(!message.correction||!editingActive)&&<p role={message.error?'alert':'status'}>{message.text}</p>}
   {stale&&<p role="alert">{c.refresh} <button type="button" className="button button--outline" disabled={busy} onClick={()=>void retry()}>{tt('refresh')}</button></p>}
   <div id={editorArea}>{editShift&&editAssignment&&<ForemanShiftInlineEditor key={editShift.id+':'+editShift.revision} shift={editShift} name={label(editShift.membership_id)} assignment={editAssignment} busy={busy} blocked={stale} onCancel={()=>{E(undefined);H(undefined)}} onSave={input=>void write('correct',input)}/>}
   {message?.correction&&editingActive&&<p role="alert">{message.text}</p>}</div>
  </section>}
  extra={<>{message?.send&&<p role={message.error?'alert':'status'}>{message.text}</p>}{scope?<ForemanScopedTimesheetSend key={scopeKey} context={context} scope={scope} recipient={agencyNames.get(validAgency)??''} pending={busy||stale||editingActive} now={now} workerName={label}
   onSend={(input,count)=>scopeRef.current===scopeKey?write('send',input,count):Promise.reject(Error('stale scope'))}/>:recipientMissing?null:<p>{c.choose}</p>}</>}/>;
}
