import {announceCompanyConnectionChange} from './company-connection-notices';
import {ShiftEntryTiming} from './ShiftEntryTiming';
import {workerShiftCopy} from './worker-shift-copy';
import {useMemberNames} from './MemberNames';
import {TimecardReportDrawer} from './TimecardReportDrawer';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {useId} from 'react';
import {ClipboardList,FileSpreadsheet} from 'lucide-react';
import {agencyTimecardsCopy} from './agency-timecards-copy';
import {timecardWorkbookCopy} from './timecard-workbook-copy';
import {factoryMonthlyCopy,presencePendingLabel} from './factory-monthly-copy';
import {buildFactoryStaffMonthlyReport} from './factory-staff-monthly-report';
import {ForemanTimesheetPreview} from './ForemanTimesheetPreview';
import {ForemanReceiptHistory} from './ForemanReceiptHistory';
import {readForemanHoursContext} from './foreman-hours-context';
import {readWithRetry} from './retry-read';
import {useAutoRetryWake} from './auto-retry';
import {returnedTimesheetCopy} from './returned-timesheet-copy';
import {ForemanWorkerCalendar} from './ForemanWorkerCalendar';
import {ForemanNfcAttendance,foremanNfcAttendanceHint} from './ForemanNfcAttendance';
import {ForemanAttendanceEntry} from './ForemanAttendanceEntry';
import {attendanceIssue,attendanceToday,hasForemanObservation,hasNfcObservationPermission} from './foreman-attendance-plan';
import {ForemanAttendanceLink} from './ForemanAttendanceDialog';
import {connectedTimeCopy} from './connected-time-copy';
import {connectedShiftDefaults,connectedShiftIssue} from './connected-shift-window';
import {NfcTapDetails} from './NfcTapDetails';
import {needsForemanReview} from './factory-worker-notice-domain';
import {foremanReviewPath,reviewRequestOpen,reviewRequestDeclined} from './foreman-review-queue';
import {nfcScheduleCorrection,nfcScheduleCorrectionCopy} from './nfc-schedule-correction';
import {shiftDayMarks} from './shift-day-marks';
import {ShiftDayBadge} from './ShiftDayBadge';
import {warsawTeamDay} from './team-communication';
import {useEffect,useMemo,useRef,useState} from 'react';import {Link,useLocation} from 'react-router-dom';import {useTranslation} from 'react-i18next';
import {RegistrationFrame} from '../components/PublicExperience';import {StagingSessionPanel} from '../modules/auth/pages/StagingSessionPanel';import {PrivateAccess} from './PrivateAccess';import {isWorkerLocal} from './worker-enrollment';import {minutesLabel} from './timecards';
import {availableFactoryPlacementWorkers,factoryHoursCall,parseFactoryHours,parseFactorySnapshot,factorySnapshotCsv,type FactoryHoursContext,type FactoryShift,type FactorySnapshot} from './factory-timecards';
import '../styles/timecards.css';import '../styles/worker-enrollment.css';
const noPlacementWorkers={
 ru:'Нет работников, которых можно назначить на эту площадку.',
 pl:'Nie ma pracowników do przydzielenia do tej lokalizacji.',
 uk:'Немає працівників, яких можна призначити на цей майданчик.',
 en:'No workers are available for assignment to this worksite.',
} as const;
const placementCopy={
 ru:{remove:'Снять с площадки',confirm:'Работник останется в агентстве без назначения на эту площадку. Его смены и табели сохранятся. Снять работника с площадки?',removed:'Работник снят с площадки. Агентство и записанные смены не изменились.',open:'Сначала нужно завершить открытую NFC-смену на этой площадке.'},
 pl:{remove:'Zakończ przydział w lokalizacji',confirm:'Pracownik pozostanie w agencji bez przydziału w tej lokalizacji. Jego zmiany i ewidencje zostaną zachowane. Zakończyć przydział?',removed:'Przydział w lokalizacji zakończony. Agencja i zapisane zmiany pozostały bez zmian.',open:'Najpierw trzeba zakończyć otwartą zmianę NFC w tej lokalizacji.'},
 uk:{remove:'Зняти з майданчика',confirm:'Працівник залишиться в агенції без призначення на цей майданчик. Його зміни й табелі збережуться. Зняти працівника з майданчика?',removed:'Працівника знято з майданчика. Агенція та записані зміни не змінилися.',open:'Спочатку потрібно завершити відкриту NFC-зміну на цьому майданчику.'},
 en:{remove:'Remove from worksite',confirm:'The worker stays with their agency but is no longer assigned to this worksite. Shifts and timesheets are kept. Remove this worker from the site?',removed:'The worker was removed from the worksite. Their agency and recorded shifts are unchanged.',open:'The open NFC shift at this site must be finished first.'},
} as const;
const staffClockCopy={
 ru:{chooseSite:'Чтобы внести часы или изменить способ учёта, выбери площадку.',nfc:'На этой площадке команда отмечается картой NFC. Вводить часы за работников вручную не нужно.'},
 pl:{chooseSite:'Aby wpisać godziny lub zmienić sposób rejestracji, wybierz lokalizację.',nfc:'W tej lokalizacji zespół rejestruje czas kartą NFC. Nie musisz wpisywać godzin ręcznie.'},
 uk:{chooseSite:'Щоб внести години або змінити спосіб обліку, вибери майданчик.',nfc:'На цьому майданчику команда реєструє час карткою NFC. Вносити години вручну не потрібно.'},
 en:{chooseSite:'Choose a worksite to enter hours or change the recording method.',nfc:'The team clocks in with NFC at this worksite. There is no need to enter their hours manually.'},
} as const;
export function FactoryTimecardsPanel({organizationId,revision=0,archiveOnly=false,placementOnly=false,placementSiteId,readOnlyWorker=false,expectedRole,expectedMembershipId,leaderSection,initialSiteId,focusWorkerId,initialMonth,reviewOnly=false,embeddedWorker=false,onWorkerClose,initialWorkerDay,onWorkerBusy,onWorkerChanged,embeddedAttendance=false,initialAttendanceDay,onAttendanceBusy}:{organizationId:string;revision?:number;archiveOnly?:boolean;placementOnly?:boolean;placementSiteId?:string;readOnlyWorker?:boolean;allowWorkerCreate?:boolean;expectedRole?:FactoryHoursContext['role'];expectedMembershipId?:string;leaderSection?:'hours'|'timesheets';initialSiteId?:string;focusWorkerId?:string;initialMonth?:string;reviewOnly?:boolean;embeddedWorker?:boolean;onWorkerClose?:()=>void;initialWorkerDay?:string;onWorkerBusy?:(busy:boolean)=>void;onWorkerChanged?:()=>void;embeddedAttendance?:boolean;initialAttendanceDay?:string;onAttendanceBusy?:(busy:boolean)=>void}){
 const {hash,search}=useLocation();
 const attendanceView=embeddedAttendance||!embeddedWorker&&!placementOnly&&expectedRole==='team_leader'&&new URLSearchParams(search).get('view')==='attendance';
 const {t,i18n}=useTranslation(),tx=(k:string)=>t('factoryHours.'+k),tt=(k:string)=>t('timecards.'+k),copy=connectedTimeCopy(i18n.language);
 const [context,setContext]=useState<FactoryHoursContext>(),[status,setStatus]=useState('checking'),[refresh,setRefresh]=useState(0),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [focusedDay,setFocusedDay]=useState(()=>embeddedWorker&&initialWorkerDay&&/^\d{4}-\d{2}-\d{2}$/.test(initialWorkerDay)?initialWorkerDay:'');
 const [attendancePerson,setAttendancePerson]=useState<{site:string;member:string;day:string;name:string}>();
 const [attendancePersonBusy,setAttendancePersonBusy]=useState(false),[attendanceReadback,setAttendanceReadback]=useState<'idle'|'loading'|'unavailable'>('idle');
 const workerChanged=useRef(false),attendanceRead=useRef<AbortController|null>(null);
 useEffect(()=>()=>attendanceRead.current?.abort(),[]);
 const [presenceBusy,setPresenceBusy]=useState(false),[bulkAttendanceOpen,setBulkAttendanceOpen]=useState(false);
 const presenceLock=(locked:boolean)=>{setPresenceBusy(locked);onAttendanceBusy?.(locked)};
 const [presenceFeedback,setPresenceFeedback]=useState<{message:string;error?:boolean}>();
 const [confirmRemoval,setConfirmRemoval]=useState(false),[removed,setRemoved]=useState(false);
 const {label,organizationLabel}=useMemberNames(organizationId,revision+refresh);
 const reportHeading=useId(),[monthPreview,setMonthPreview]=useState(false),[exporting,setExporting]=useState(false),[exportError,setExportError]=useState(false);
 const [foremanSentMessage,setForemanSentMessage]=useState<string>();
 const [site,setSite]=useState(placementSiteId??initialSiteId??''),[worker,setWorker]=useState(''),[mode,setMode]=useState<'self'|'attendance'>('self'),[date,setDate]=useState(warsawTeamDay),[start,setStart]=useState('08:00'),[end,setEnd]=useState('16:00'),[pause,setPause]=useState(0),[paid,setPaid]=useState(false),[comment,setComment]=useState(''),[note,setNote]=useState(''),[editing,setEditing]=useState<FactoryShift>(),[assignmentStart,setAssignmentStart]=useState(new Date().toISOString().slice(0,10)),[snapshot,setSnapshot]=useState<FactorySnapshot>(),[history,setHistory]=useState<{action:string;note:string;after:FactoryShift}[]>();
 const [returnedSelection,setReturnedSelection]=useState<import('./factory-timecards').ReturnedFactoryReceipt>();
 const [month,setMonth]=useState(()=>initialMonth??(reviewOnly?'':warsawTeamDay().slice(0,7))),[filterChoice,setWorkerFilter]=useState(''),[attendanceOpen,setAttendanceOpen]=useState(false),[attendanceDay,setAttendanceDay]=useState(()=>{const day=embeddedAttendance?initialAttendanceDay:new URLSearchParams(search).get('day');return day&&/^\d{4}-\d{2}-\d{2}$/.test(day)?day:warsawTeamDay()});
 const reportMonth=month||warsawTeamDay().slice(0,7);
 const foremanTimesheets=expectedRole==='team_leader'&&leaderSection==='timesheets';
 const contextMonth=foremanTimesheets?reportMonth:undefined;
 useEffect(()=>{if(embeddedWorker)onWorkerBusy?.(busy||!!editing||attendanceOpen)},[embeddedWorker,onWorkerBusy,busy,editing,attendanceOpen]);
 const attendanceForm=useRef<HTMLFormElement>(null),op=useRef(crypto.randomUUID()),pending=useRef(false),dirty=()=>{op.current=crypto.randomUUID();setNotice('')};
 useEffect(()=>{const c=new AbortController();setContext(undefined);setStatus('checking');void readWithRetry(signal=>expectedRole==='team_leader'&&expectedMembershipId?readForemanHoursContext(organizationId,expectedMembershipId,contextMonth,signal):factoryHoursCall(organizationId,'context',undefined,signal).then(v=>parseFactoryHours(v,organizationId)),c.signal,3).then(v=>{if(expectedRole&&v.role!==expectedRole||expectedMembershipId&&v.membershipId!==expectedMembershipId)throw Error('denied');if(!c.signal.aborted){setContext(v);setStatus('ready')}}).catch(e=>{if(!c.signal.aborted)setStatus(['login','denied'].includes(e.message)?e.message:'unavailable')});return()=>c.abort()},[organizationId,revision,refresh,expectedRole,expectedMembershipId,contextMonth]);
 useAutoRetryWake(status==='unavailable',refresh,()=>setRefresh(n=>n+1));
 useEffect(()=>{setSnapshot(undefined);setHistory(undefined);setEditing(undefined)},[organizationId,revision]);
 const activeSite=placementOnly?placementSiteId??'':site,chosen=context?.sites.find(s=>s.id===activeSite),leader=context?.role==='team_leader',factoryAdmin=context?.role==='factory_admin',own=context?.role==='worker';
 const placementWorkers=context?.role==='agency_admin'?availableFactoryPlacementWorkers(context,organizationId,activeSite):[];
 const canPropose=placementWorkers.some(w=>w.membershipId===worker);
 const emptyPlacement=noPlacementWorkers[i18n.language.split('-')[0] as keyof typeof noPlacementWorkers]??noPlacementWorkers.en;
 useEffect(()=>{if(leaderSection&&(leader||factoryAdmin)&&context?.sites.length===1)setSite(current=>current||context.sites[0].id)},[leaderSection,leader,factoryAdmin,context]);
 const focus=context?.role==='team_leader'&&focusWorkerId?context.assignments.find(a=>a.worksiteId===initialSiteId&&a.membershipId===focusWorkerId):undefined;
 const workerFilter=focus?.membershipId??filterChoice;
 const activePlacement=focus&&context?.placements.find(p=>p.worksiteId===focus.worksiteId&&p.membershipId===focus.membershipId&&p.agencyId===focus.agencyId&&p.state==='approved');
 const administrationRows=context?.shifts.filter(s=>(!site||s.worksite_id===site)&&(!month||s.data.localDate.startsWith(month+'-'))&&(!reviewOnly||needsForemanReview(s)))??[];
 useEffect(()=>{if(chosen)setMode(chosen.mode??'self')},[chosen?.id,chosen?.mode,chosen?.modeRevision]);
 const rows=context?.assignments.filter(a=>a.worksiteId===site)??[];
 useEffect(()=>{
  if(attendanceView||monthPreview)return;
  const reload=()=>{if(!pending.current)setRefresh(n=>n+1)};
  window.addEventListener('timeax-foreman-attendance-updated',reload);
  return()=>window.removeEventListener('timeax-foreman-attendance-updated',reload);
 },[attendanceView,monthPreview]);
 const manualRows=rows.filter(a=>a.nfc!==true),allNfc=rows.length>0&&manualRows.length===0;
 const correctable=(s:FactoryShift)=>!reviewRequestOpen(s)&&!hasForemanObservation(s)&&(s.leaderCanCorrect??(s.source==='attendance'||!!s.data.nfcTaps&&context?.assignments.some(a=>a.worksiteId===s.worksite_id&&a.membershipId===s.membership_id&&a.nfc===true)));
 const currentManualRows=focus?manualRows.filter(a=>a.membershipId===focus.membershipId):manualRows;
 const canCreate=leader&&chosen?.mode==='attendance'&&currentManualRows.length>0&&leaderSection!=='timesheets';
 const pendingPresence=(s:FactoryShift)=>embeddedWorker&&!s.sent&&!hasForemanObservation(s)&&s.data.nfcPresence==='pending';
 const canWrite=leader&&(editing?(correctable(editing)||pendingPresence(editing)):canCreate&&attendanceOpen);
 const entryRows=editing?rows:currentManualRows;
 const editingAssignment=entryRows.find(a=>a.membershipId===worker);
 const editingPresence=!!editing&&editing.source==='attendance'&&'foremanRecorded' in editing.data&&editing.data.foremanRecorded===true;
 const clockDraft={localDate:date,startTime:start,endTime:end};
 const dateIssue=!canWrite?'':editingPresence&&editingAssignment?attendanceIssue(clockDraft,{person:editingAssignment}):connectedShiftIssue(clockDraft,editingAssignment??{});
 const monitoredShifts=leader||factoryAdmin?administrationRows.filter(s=>!workerFilter||s.membership_id===workerFilter):context?.shifts.filter(s=>!site||s.worksite_id===site)??[];
 const visibleShifts=embeddedWorker&&focusedDay?monitoredShifts.filter(s=>s.data.localDate===focusedDay):monitoredShifts;
 const dayMarks=shiftDayMarks(monitoredShifts,s=>s.membership_id);
 const locale=i18n.resolvedLanguage||i18n.language||'pl',monthlyCopy=factoryMonthlyCopy(locale),agencyCopy=agencyTimecardsCopy(locale);
 const staffCopy=staffClockCopy[locale.split('-')[0] as keyof typeof staffClockCopy]??staffClockCopy.en;
 const removalCopy=placementCopy[locale.split('-')[0] as keyof typeof placementCopy]??placementCopy.en;
 const teamHome='/workspace/'+organizationId+'#leader-team';
 const personWords=({pl:{actions:'Działania',scans:'Odczyty NFC'},en:{actions:'Actions',scans:'NFC scans'},ru:{actions:'Действия',scans:'Касания NFC'},uk:{actions:'Дії',scans:'Дотики NFC'}} as Record<string,{actions:string;scans:string}>)[locale.split('-')[0]]??{actions:'Działania',scans:'Odczyty NFC'};
 const reportTitle=t('monthlyTimesheets.title');
 const isStaffHours=!archiveOnly&&(leader||factoryAdmin&&leaderSection!=='timesheets');
 const monthlyOptions=context&&isStaffHours?{membershipId:expectedMembershipId??context.membershipId,organizationId,role:(leader?'team_leader':'factory_admin') as 'team_leader'|'factory_admin',month:reportMonth,title:reportTitle,siteId:site||undefined,resolveWorkerName:label}:undefined;
 const allMonthly=context&&monthlyOptions?buildFactoryStaffMonthlyReport(context,monthlyOptions):undefined;
 const monthlyReport=context&&monthlyOptions&&workerFilter?buildFactoryStaffMonthlyReport(context,{...monthlyOptions,workerMembershipId:workerFilter}):allMonthly;
 const monthlyWorkers=Array.from(new Set([...(context?.assignments??[]).filter(a=>!site||a.worksiteId===site).map(a=>a.membershipId),...(allMonthly?.rows??[]).map(s=>s.membershipId),...(allMonthly?.provisionalRows??[]).map(s=>s.membershipId)])).sort((a,b)=>label(a).localeCompare(label(b),locale)||a.localeCompare(b));
 const reportShiftMarks=monthlyReport?shiftDayMarks(monthlyReport.rows,s=>s.membershipId):undefined;
 async function exportStaffMonth(){
  if(exporting||!monthlyReport?.rows.length)return;
  setExporting(true);setExportError(false);
  try{const excel=await import('./timecard-xlsx');await excel.downloadAgencyTimecardWorkbook(monthlyReport,timecardWorkbookCopy(t,locale,false),workerFilter||undefined)}
  catch{setExportError(true)}finally{setExporting(false)}
 }
 const [now,setNow]=useState(Date.now);
 useEffect(()=>{
  const target=/^#shift-([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.exec(hash)?.[1];
  if(!focus||!target||!context?.shifts.some(s=>s.id===target&&s.worksite_id===focus.worksiteId&&s.membership_id===focus.membershipId))return;
  const frame=requestAnimationFrame(()=>{const row=document.getElementById('shift-'+target);row?.focus({preventScroll:true});row?.scrollIntoView({block:'start'});});
  return()=>cancelAnimationFrame(frame);
 },[hash,context,focus]);
 const upcoming=monitoredShifts.some(s=>s.state==='needs-review'&&Date.parse(s.data.endAt)>now);
 useEffect(()=>{
  if(!leader||!upcoming)return;
  const timer=window.setInterval(()=>{if(!document.hidden)setNow(Date.now())},10_000);
  return()=>window.clearInterval(timer);
 },[leader,upcoming]);
 const blob=useMemo(()=>snapshot?URL.createObjectURL(new Blob([factorySnapshotCsv(snapshot,factoryAdmin?'sent':'received')],{type:'text/csv;charset=utf-8'})):undefined,[snapshot,factoryAdmin]);useEffect(()=>()=>{if(blob)URL.revokeObjectURL(blob)},[blob]);
 async function act(action:string,body?:Record<string,unknown>){if(pending.current)return;pending.current=true;setBusy(true);onAttendanceBusy?.(true);setNotice('');try{
 const value=await factoryHoursCall(organizationId,action,body?{...body,...(!['history','create','correct','presence-correct'].includes(action)?{operationId:crypto.randomUUID()}:{})}:undefined);
 if(action==='create'||action==='correct'||action==='presence-correct'){
  onWorkerChanged?.();
  window.dispatchEvent(new Event('timeax-timecards-changed'));
  if(attendanceView)window.dispatchEvent(new Event('timeax-foreman-attendance-updated'));
 }
 if(action==='revoke-placement'&&body?.confirmed===true){
  const result=value as {id?:string;state?:string};
  if(result?.id!==body.id||result?.state!=='revoked')throw Error('uncertain');
  setRemoved(true);setConfirmRemoval(false);onWorkerChanged?.();announceCompanyConnectionChange(organizationId);
 }
 if(action.startsWith('read/')){
  const opened=parseFactorySnapshot((value as {snapshot:unknown}).snapshot);
  if(factoryAdmin){
   const metadata=context?.archive.find(a=>a.id===action.slice(5));
   if(!metadata||opened.factoryId!==organizationId||opened.worksiteId!==metadata.worksiteId||
    opened.organizationId!==metadata.agencyId||opened.dateFrom!==metadata.dateFrom||opened.dateTo!==metadata.dateTo)throw Error('denied');
  }
  setSnapshot(opened);
 }
 else if(action==='history'){const v=value as {events:typeof history};if(!Array.isArray(v.events))throw Error();setHistory(v.events)}
 else{setNotice('saved');setAttendanceOpen(false);setEditing(undefined);setNote('');op.current=crypto.randomUUID();setRefresh(n=>n+1)}
 }catch(e){setNotice((e as Error).message||'uncertain');setRefresh(n=>n+1)}finally{pending.current=false;setBusy(false);onAttendanceBusy?.(false)}}
 function openAttendance(member?:string){
  const a=manualRows.find(a=>a.membershipId===member);
  const preferred=connectedShiftDefaults(attendanceDay,'08:00','16:00',a??{});
  setEditing(undefined);setAttendanceOpen(true);setWorker(member??'');setDate(attendanceDay);setStart(preferred.startTime);setEnd(preferred.endTime);setPause(0);setPaid(false);setComment('');setNote('');dirty();
  requestAnimationFrame(()=>{attendanceForm.current?.focus({preventScroll:true});attendanceForm.current?.scrollIntoView({block:'nearest'});});
 }
 const chooseSite=<label className="field-label">{tt('site')}<select value={site} disabled={busy||presenceBusy||bulkAttendanceOpen||!!editing||attendanceReadback!=='idle'} onChange={e=>{setSite(e.target.value);setWorker('');setWorkerFilter('');setAttendanceOpen(false);setBulkAttendanceOpen(false);setPresenceFeedback(undefined);setSnapshot(undefined);setMonthPreview(false);setExportError(false);dirty()}}><option value="">{isStaffHours&&!attendanceView?t('common.all'):tt('choose')}</option>{context?.sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>;
 const [applyScheduleLabel,scheduleCorrectionReason]=nfcScheduleCorrectionCopy(i18n.resolvedLanguage);
 function edit(s:FactoryShift,schedule?:{startTime:string;endTime:string}){setEditing(s);setSite(s.worksite_id);setWorker(s.membership_id);setDate(s.data.localDate);setStart(schedule?.startTime??s.data.startTime);setEnd(schedule?.endTime??s.data.endTime);setPause(s.data.breakMinutes);setPaid(s.data.breakTreatment==='paid');setComment(s.data.comment);setNote(schedule?scheduleCorrectionReason:'');dirty();requestAnimationFrame(()=>{attendanceForm.current?.focus({preventScroll:true});attendanceForm.current?.scrollIntoView({block:'nearest'});})}
 const editor=canWrite&&<form ref={attendanceForm} tabIndex={-1} className={"auth-form"+(attendanceView?" notice-box foreman-attendance-sheet__entry":"")} onSubmit={e=>{e.preventDefault();if(!canWrite||dateIssue)return;void act(editing?(pendingPresence(editing)?'presence-correct':'correct'):'create',{worksiteId:site,membershipId:worker,operationId:op.current,localDate:date,startTime:start,endTime:end,breakStatus:editing&&pause===editing.data.breakMinutes?editing.data.breakStatus:pause?'taken':'not-taken',breakMinutes:pause,breakTreatment:paid?'paid':'unpaid',comment,...(editing?{id:editing.id,revision:editing.revision,reason:note}:{})})}}>
 <h3>{tt(editing?'correctTitle':'newShift')}</h3>{leader&&<label className="field-label">{tt('workerRef')}<select value={worker} required disabled={busy||!!editing} onChange={e=>{setWorker(e.target.value);dirty()}}><option value="">{tt('choose')}</option>{entryRows.map(a=><option value={a.membershipId} key={a.membershipId}>{a.agencyName} · {label(a.membershipId)}</option>)}</select></label>}

 <label className="field-label">{tt('date')}<input type="date" required value={date} disabled={busy||!!editing&&pendingPresence(editing)} onInput={e=>{setDate(e.currentTarget.value);dirty()}} onChange={e=>{setDate(e.target.value);dirty()}}/></label>
 <div className="timecards-pair"><label className="field-label">{tt('start')}<input type="time" required value={start} disabled={busy} onInput={e=>{setStart(e.currentTarget.value);dirty()}} onChange={e=>{setStart(e.target.value);dirty()}}/></label><label className="field-label">{tt('end')}<input type="time" required value={end} disabled={busy} onInput={e=>{setEnd(e.currentTarget.value);dirty()}} onChange={e=>{setEnd(e.target.value);dirty()}}/></label></div><p>{tt('overnight')} {tt('zone')}</p>
 <label className="field-label">{tt('break')}<input type="number" min="0" max="1439" required value={pause} disabled={busy} onInput={e=>{setPause(Number(e.currentTarget.value));dirty()}} onChange={e=>{setPause(Number(e.target.value));dirty()}}/></label><label className="timecards-check"><input type="checkbox" checked={paid} disabled={busy||!pause} onChange={e=>{setPaid(e.target.checked);dirty()}}/>{tt('paidBreak')}</label>
 <label className="field-label">{tt('comment')}<small className="muted-copy">{t('hostedPrivacy.noteHint')}</small><input value={comment} maxLength={500} disabled={busy} onChange={e=>{setComment(e.target.value);dirty()}}/></label>
 {editing&&<label className="field-label">{tt('reason')}<small className="muted-copy">{t('hostedPrivacy.noteHint')}</small><input value={note} minLength={2} maxLength={500} required disabled={busy} onChange={e=>{setNote(e.target.value);dirty()}}/></label>}
 {dateIssue==='future-connected'&&<p role="status">{copy.future}</p>}{dateIssue==='outside-assignment-period'&&<p role="status">{workerShiftCopy(i18n.language).outsideAssignment}</p>}
 <button className="button button--primary button--full" disabled={busy||!site||!worker||!!dateIssue}>{tt(editing?'saveCorrection':'save')}</button>{(editing||attendanceView||embeddedWorker)&&<button type="button" className="button button--outline" disabled={busy} onClick={()=>{setEditing(undefined);setAttendanceOpen(false);dirty()}}>{tt('cancel')}</button>}
 </form>;
 if(attendanceView){
  const attendanceLocked=busy||presenceBusy||attendanceReadback!=='idle';
  const openPerson=(membershipId:string,agencyId:string)=>{
   if(attendanceLocked||editing||!leader||!expectedMembershipId||!chosen||!rows.some(a=>a.membershipId===membershipId&&a.agencyId===agencyId))return;
   workerChanged.current=false;setAttendancePersonBusy(false);onAttendanceBusy?.(true);
   setAttendancePerson({site:chosen.id,member:membershipId,day:attendanceDay,name:label(membershipId)});
  };
  async function refreshAttendanceFromWorker(){
   if(!expectedMembershipId||attendanceRead.current)return;
   const controller=new AbortController();attendanceRead.current=controller;
   setAttendanceReadback('loading');onAttendanceBusy?.(true);
   try{
    const next=await readForemanHoursContext(organizationId,expectedMembershipId,undefined,controller.signal);
    if(!controller.signal.aborted){setContext(next);setStatus('ready');setAttendanceReadback('idle')}
   }catch(e){if(!controller.signal.aborted){
    const status=e instanceof Error?e.message:'unavailable';
    if(status==='login'||status==='denied'){setContext(undefined);setStatus(status)}
    setAttendanceReadback('unavailable');
   }}finally{if(!controller.signal.aborted){attendanceRead.current=null;onAttendanceBusy?.(false)}}
  }
  function closePerson(){
   setAttendancePerson(undefined);setAttendancePersonBusy(false);
   if(workerChanged.current){workerChanged.current=false;void refreshAttendanceFromWorker()}else onAttendanceBusy?.(false);
  }
  const nfcTeam=rows.some(a=>a.nfc===true)||!!chosen?.nfcPresenceRequired;
  const wantsPresence=nfcTeam?chosen?.nfcPresenceRequired===true:chosen?.mode==='attendance';
  const showBulk=!!chosen&&(chosen.mode==='attendance'&&rows.some(a=>a.nfc!==true)||chosen.nfcPresenceRequired===true&&rows.some(a=>a.nfc===true));
  const attendanceFeedback=(message:string,error?:boolean)=>{setPresenceFeedback({message,error});setRefresh(n=>n+1);window.dispatchEvent(new Event('timeax-foreman-attendance-updated'))};
  const allShifts=context?[...context.shifts,...(context.cancelledPresence??[])]:[];
  const byPerson=new Map<string,FactoryShift[]>();
  for(const shift of allShifts){
   if(shift.worksite_id!==site||shift.data.localDate!==attendanceDay)continue;
   const existing=byPerson.get(shift.membership_id);
   if(existing)existing.push(shift);else byPerson.set(shift.membership_id,[shift]);
  }
  return <section id={embeddedAttendance?undefined:'factory-attendance'} className="foreman-attendance-sheet" aria-busy={busy||presenceBusy||status==='checking'}>
   {!embeddedAttendance&&<h2>{copy.presence}</h2>}
   {!context?<><p role="status">{tt(status)}</p>{status==='unavailable'&&<button type="button" className="button button--outline" onClick={()=>setRefresh(n=>n+1)}>{tt('refresh')}</button>}</>:!leader?<p role="status">{tt('denied')}</p>:<>
    <div className="foreman-attendance-sheet__filters">
     {context.sites.length>1&&chooseSite}
     {context.sites.length===1&&chosen&&<p><strong>{chosen.name}</strong></p>}
     <label className="field-label">{tt('date')}<input type="date" required value={attendanceDay} max={attendanceToday()} disabled={!chosen||attendanceLocked||!!editing} onChange={e=>{setAttendanceDay(e.target.value);setAttendanceOpen(false);setPresenceFeedback(undefined);dirty()}}/></label>
    </div>
    {notice&&<p role={notice==='saved'?'status':'alert'}>{notice==='saved'?tx('saved'):notice==='outside-assignment-period'?workerShiftCopy(i18n.language).outsideAssignment:notice==='entry-mode'?copy.modeHelp:tt(['login','denied','invalid','conflict','period-closed'].includes(notice)?notice:'uncertain')}</p>}
    {presenceFeedback&&<p role={presenceFeedback.error?'alert':'status'}>{presenceFeedback.message}</p>}
    {attendanceReadback==='loading'&&<p role="status">{tt('checking')}</p>}
    {attendanceReadback==='unavailable'&&<p role="alert">{tt('unavailable')} <button type="button" className="button button--outline button--small" onClick={()=>void refreshAttendanceFromWorker()}>{tt('refresh')}</button></p>}
    {!chosen?<p>{context.sites.length?staffCopy.chooseSite:tt('noAssignment')}</p>:<>
     <label className="foreman-attendance-sheet__switch">
      <span><strong>{copy.presence}</strong><small>{nfcTeam?foremanNfcAttendanceHint(locale,wantsPresence):wantsPresence?copy.attendanceHelp:copy.selfHelp}</small></span>
      <input type="checkbox" role="switch" aria-label={copy.presence} checked={wantsPresence}
       disabled={attendanceLocked||bulkAttendanceOpen||!!editing||nfcTeam&&typeof chosen.nfcPresenceRequired!=='boolean'}
       onChange={event=>{const enabled=event.target.checked;
        void (nfcTeam?act('set-nfc-presence',{worksiteId:site,enabled}):act('set-mode',{worksiteId:site,mode:enabled?'attendance':'self',revision:chosen.modeRevision}));
       }}/>
     </label>
     {showBulk&&!editing&&<ForemanAttendanceEntry key={site} organizationId={organizationId} site={chosen} day={attendanceDay} open={bulkAttendanceOpen}
      assignments={rows} shifts={allShifts} label={label} locked={attendanceLocked||attendanceOpen} onOpenWorker={openPerson} onVisible={setBulkAttendanceOpen} onBusy={presenceLock} onRefresh={attendanceFeedback}/>}
     {editor}
     {attendanceDay&&<ForemanNfcAttendance key={site+':'+attendanceDay} organizationId={organizationId} site={chosen} day={attendanceDay} assignments={rows} shifts={allShifts} label={label}
      locked={attendanceLocked||attendanceOpen||bulkAttendanceOpen||!!editing} onOpenWorker={openPerson} workerLinkDisabled={attendanceLocked||!!editing} onBusy={presenceLock} onRefresh={attendanceFeedback}/>}
     {nfcTeam&&rows.some(a=>a.nfc!==true)&&!embeddedAttendance&&<Link className="button button--outline button--small" to={'/workspace/'+organizationId+'/factory-timecards?'+new URLSearchParams({site})}>{t('nav.attendanceSettings')}</Link>}
     {!rows.length&&<p>{copy.emptyTeam}</p>}
     {attendanceDay&&<ul className="foreman-attendance-sheet__rows">
      {rows.map(a=>{
       const personShifts=(byPerson.get(a.membershipId)??[]).filter(s=>s.agency_id===a.agencyId);
       const special=(s:FactoryShift)=>!!s.data.nfcTaps&&(!!s.data.nfcPresence||hasForemanObservation(s)||hasNfcObservationPermission(s))&&typeof chosen.nfcPresenceRequired==='boolean';
       const recorded=personShifts.filter(s=>s.data.nfcPresence!=='cancelled'&&!special(s));
       if(!recorded.length&&personShifts.some(special))return null;
       return <li className="foreman-attendance-sheet__row" key={a.membershipId+':'+a.agencyId}>
        <span><button type="button" className="foreman-attendance-worker-link" aria-haspopup="dialog" disabled={attendanceLocked||!!editing} onClick={()=>openPerson(a.membershipId,a.agencyId)}>{label(a.membershipId)}</button><small>{a.agencyName}{a.nfc===true?' · NFC':''}</small></span>
        {recorded.length?<div className="foreman-attendance-sheet__shift-list">{recorded.map(s=><div key={s.id}>
         <strong>{s.data.startTime}–{s.data.endTime}</strong>
         {!s.sent&&correctable(s)&&<button type="button" className="button button--outline button--small" disabled={attendanceLocked||attendanceOpen||bulkAttendanceOpen||!!editing} onClick={()=>edit(s)}>{tt('edit')}</button>}
        </div>)}</div>:<span>{copy.noHours}</span>}
       </li>;
      })}
     </ul>}
    </>}
   </>}
   {attendancePerson&&expectedMembershipId&&<AgencyBookDrawer centered className="foreman-worker-drawer foreman-attendance-worker-drawer" title={attendancePerson.name} closeLabel={t('common.close')} busy={attendancePersonBusy} onClose={closePerson}>
    <FactoryTimecardsPanel key={attendancePerson.site+':'+attendancePerson.member} organizationId={organizationId} expectedRole="team_leader" expectedMembershipId={expectedMembershipId}
     leaderSection="hours" initialSiteId={attendancePerson.site} focusWorkerId={attendancePerson.member} initialMonth={attendancePerson.day?attendancePerson.day.slice(0,7):undefined} initialWorkerDay={attendancePerson.day}
     embeddedWorker onWorkerBusy={setAttendancePersonBusy} onWorkerChanged={()=>{workerChanged.current=true}} onWorkerClose={closePerson}/>
   </AgencyBookDrawer>}
  </section>;
 }
 if(placementOnly)return <section className="worker-enrollment timecards" aria-busy={busy}>
  <h3>{tx('placement')}</h3>
  {!context?<p role="status">{tt(status)}</p>:context.role!=='agency_admin'?<p role="status">{tt('denied')}</p>:!chosen?<p role="status">{tt('noAssignment')}</p>:<>
   {placementWorkers.length?<form className="auth-form" onSubmit={e=>{e.preventDefault();if(!canPropose||!assignmentStart)return;void act('propose-placement',{worksiteId:activeSite,membershipId:worker,startsAt:assignmentStart+'T00:00:00.000Z'})}}>
    <label className="field-label">{tt('workerRef')}<select required value={canPropose?worker:''} disabled={busy} onChange={e=>setWorker(e.target.value)}><option value="">{tt('choose')}</option>{placementWorkers.map(w=><option key={w.membershipId} value={w.membershipId}>{label(w.membershipId,false)}</option>)}</select></label>
    <label className="field-label">{tx('starts')}<input type="date" required value={assignmentStart} disabled={busy} onChange={e=>setAssignmentStart(e.target.value)}/></label>
    <button className="button button--primary" disabled={busy||!canPropose||!assignmentStart}>{tx('propose')}</button>
   </form>:<p>{emptyPlacement}</p>}
   {context.placements.filter(p=>p.worksiteId===activeSite&&p.agencyId===organizationId).map(p=><article className="notice-box timecards-row" key={p.id}>
    <strong>{label(p.membershipId)}</strong><p>{tx(p.state)} · {new Date(p.startsAt).toLocaleDateString()}</p>
    {p.state!=='revoked'&&<button type="button" className="button button--outline" disabled={busy} onClick={()=>void act('revoke-placement',{worksiteId:activeSite,id:p.id})}>{tx('revoke')}</button>}
   </article>)}
  </>}
  {notice&&<p role={notice==='saved'?'status':'alert'}>{notice==='saved'?tx('saved'):notice==='outside-assignment-period'?workerShiftCopy(i18n.language).outsideAssignment:notice==='entry-mode'?copy.modeHelp:notice==='active-shift'?removalCopy.open:tt(['login','denied','invalid','conflict','period-closed'].includes(notice)?notice:'uncertain')}</p>}
  <button type="button" className="button button--outline" disabled={busy||status==='checking'} onClick={()=>setRefresh(n=>n+1)}>{tt('refresh')}</button>
 </section>;
 if(removed)return <section className="worker-enrollment timecards"><p role="status">{removalCopy.removed}</p>{onWorkerClose?<button type="button" className="button button--outline" onClick={onWorkerClose}>{t('common.close')}</button>:<Link className="button button--outline" to={teamHome}>{t('nav.teams')}</Link>}</section>;
 if(context&&focusWorkerId&&!focus)return <section className="worker-enrollment timecards"><p role="status">{tt('noAssignment')}</p>{!embeddedWorker&&<Link to={teamHome}>{t('nav.teams')}</Link>}</section>;
 return <section className="worker-enrollment timecards" aria-busy={busy}>{!embeddedWorker&&<h2>{focus?label(focus.membershipId,false):leaderSection==='timesheets'?t('workflow.factory.sections.timesheets'):tx(archiveOnly?'received':'title')}</h2>}
 {foremanSentMessage&&<p className="notice-box" role="status">{foremanSentMessage}</p>}
 {!context?<p role="status">{tt(status)}</p>:factoryAdmin&&context.factoryAdminRead!==true?<p role="status">{tt('unavailable')}</p>:<>
 {focus&&<section className="notice-box"><p>{focus.agencyName}{chosen?.name?' · '+chosen.name:''}</p>
  <div className="form-actions">{!embeddedWorker&&<Link className="button button--outline button--small" to={teamHome}>{t('nav.teams')}</Link>}{reviewOnly&&<Link className="button button--outline button--small" to={'/workspace/'+organizationId+'/factory-timecards?'+new URLSearchParams({site:focus.worksiteId,worker:focus.membershipId})}>{tt('shifts')}</Link>}</div>
  <label className="field-label">{t('exports.periodMonth')}<input type="month" value={month} disabled={busy||!!editing} onChange={e=>{setMonth(e.target.value);setFocusedDay('')}}/></label>
  {embeddedWorker&&<ForemanWorkerCalendar month={reportMonth} shifts={monitoredShifts} day={focusedDay} onDay={setFocusedDay} onMonth={value=>{setMonth(value);setFocusedDay('')}} disabled={busy||!!editing}/>}
  {embeddedWorker&&activePlacement&&<p className="muted-copy">{tx('approved')} · {new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeZone:'Europe/Warsaw'}).format(new Date(activePlacement.startsAt))}</p>}
  {activePlacement&&<details className="leader-team__person-actions" open={confirmRemoval||undefined}><summary>{personWords.actions}</summary>{confirmRemoval?<div className="form-actions"><p>{removalCopy.confirm}</p><button type="button" className="button button--outline" disabled={busy} onClick={()=>setConfirmRemoval(false)}>{t('common.cancel')}</button><button type="button" className="button button--primary" disabled={busy} onClick={()=>void act('revoke-placement',{worksiteId:focus.worksiteId,id:activePlacement.id,confirmed:true})}>{removalCopy.remove}</button></div>:<button type="button" className="button button--outline" disabled={busy||!!editing} onClick={()=>setConfirmRemoval(true)}>{removalCopy.remove}</button>}</details>}
 </section>}
 {!focus&&(!archiveOnly||factoryAdmin||leader&&leaderSection==='timesheets')&&<>{own?<p><Link to={'/workspace/'+organizationId}>{workerShiftCopy(i18n.language).back}</Link></p>:chooseSite}</>}
 {leader&&leaderSection==='timesheets'&&!focus&&!!context.returnedReceipts?.length&&<section className="notice-box timecards-row">
  <h3>{returnedTimesheetCopy(locale).pending}</h3>
  {context.returnedReceipts.map(item=><article key={item.id} id={'factory-return-'+item.id} className="notice-box" tabIndex={-1}>
   <strong>{context.sites.find(s=>s.id===item.worksiteId)?.name} · {context.agencies.find(a=>a.id===item.agencyId&&a.worksiteId===item.worksiteId)?.name}</strong>
   <p>{item.dateFrom} – {item.dateTo}</p><p>{item.returnReason}</p>
   <button type="button" className="button button--outline" disabled={busy} onClick={()=>{setSite(item.worksiteId);setMonth(item.dateFrom.slice(0,7));setWorkerFilter('');setForemanSentMessage(undefined);setReturnedSelection(item);setMonthPreview(true)}}>{returnedTimesheetCopy(locale).check}</button>
  </article>)}
 </section>}
 {isStaffHours&&!focus&&(!leader||leaderSection==='timesheets')&&<section className="notice-box timecards-row" aria-labelledby={reportHeading}>
  <h3 id={reportHeading}>{reportTitle}</h3>
  <div className="timecards-pair">
   <label className="field-label">{t('exports.periodMonth')}<input type="month" value={month} onChange={e=>{setMonth(e.target.value);setWorkerFilter('');setMonthPreview(false)}}/></label>
   {!focus&&<label className="field-label">{tt('workerRef')}<select value={workerFilter} onChange={e=>{setWorkerFilter(e.target.value);setMonthPreview(false)}}><option value="">{t('common.all')}</option>{monthlyWorkers.map(id=><option key={id} value={id}>{label(id)}</option>)}</select></label>}
  </div>
  {monthlyReport?<p>{monthlyCopy.checked}: <strong>{monthlyReport.checkedCount}</strong> · {monthlyCopy.pending}: <strong>{monthlyReport.rows.length-monthlyReport.checkedCount}</strong>{monthlyReport.provisionalRows.length>0&&<> · {monthlyCopy.provisionalTitle}: <strong>{monthlyReport.provisionalRows.length}</strong></>}</p>:<p>{tx('siteHoursEmpty')}</p>}
  <div className="timecards-actions"><button type="button" className="button button--primary" disabled={busy||!leader&&!monthlyReport} onClick={()=>{setForemanSentMessage(undefined);setReturnedSelection(undefined);setMonthPreview(true)}}><ClipboardList size={17} aria-hidden="true"/>{agencyCopy.openTimecard}</button>
   {!leader&&<button type="button" className="button button--outline" disabled={busy||exporting||!monthlyReport?.rows.length} onClick={()=>void exportStaffMonth()}><FileSpreadsheet size={17} aria-hidden="true"/>{exporting?agencyCopy.exporting:agencyCopy.exportDocument}</button>}
  </div>
  {exportError&&<p role="alert">{agencyCopy.exportError}</p>}
  {monthPreview&&leader&&<ForemanTimesheetPreview initial={context} siteId={site} workerId={workerFilter} initialMonth={returnedSelection?.dateFrom.slice(0,7)??reportMonth} initialReturn={returnedSelection} label={label}
   onClose={(changed,sentMessage)=>{if(sentMessage)setForemanSentMessage(sentMessage);setMonthPreview(false);if(changed)setRefresh(n=>n+1)}}/>}
  {monthPreview&&!leader&&monthlyReport&&<TimecardReportDrawer title={reportTitle} snapshot={monthlyReport} shiftMarks={reportShiftMarks} lockedWorker={workerFilter||undefined} onClose={()=>setMonthPreview(false)}/>}
 </section>}
 {!archiveOnly&&leaderSection!=='timesheets'&&<>
 {embeddedWorker&&notice==='saved'&&<p role="status">{tx('saved')}</p>}
 {!focus&&!own&&chosen&&<p>{tx('mode')}: <strong>{allNfc?'NFC':tx(chosen.mode??'unset')}</strong></p>}
 {leader&&!chosen&&context.sites.length>1&&<p className="muted-copy">{staffCopy.chooseSite}</p>}
 {leader&&chosen&&!focus&&!allNfc&&<p className="notice-box">{chosen.mode==='attendance'?(manualRows.length?copy.attendanceHelp:copy.emptyTeam):chosen.mode==='self'?copy.selfHelp:copy.unset}</p>}
 {canCreate&&!!focus&&!editing&&<button type="button" className={'button '+(attendanceOpen?'button--outline':'button--primary')} aria-expanded={attendanceOpen} onClick={()=>{if(attendanceOpen){setAttendanceOpen(false);dirty()}else openAttendance(currentManualRows.length===1?currentManualRows[0].membershipId:undefined)}}>{copy.record}</button>}
 {leader&&!focus&&<ForemanAttendanceLink className="button button--primary" to={'/workspace/'+organizationId+'/factory-timecards?'+new URLSearchParams(site?{view:'attendance',site}:{view:'attendance'})+'#factory-attendance'}>{copy.presence}</ForemanAttendanceLink>}
 {leader&&chosen&&!allNfc&&!focus&&<form className="auth-form" onSubmit={e=>{e.preventDefault();void act('set-mode',{worksiteId:site,mode,revision:chosen?.modeRevision})}}>
 <label className="field-label">{tx('mode')}<select value={mode} disabled={busy} onChange={e=>setMode(e.target.value as 'self'|'attendance')}><option value="self">{tx('self')}</option><option value="attendance">{tx('attendance')}</option></select></label><p>{copy.modeHelp}</p><button className="button button--outline button--full" disabled={busy||!site}>{tx('saveMode')}</button></form>}
 {context.role==='agency_admin'&&chosen&&(placementWorkers.length?<form className="auth-form" onSubmit={e=>{e.preventDefault();if(!canPropose||!assignmentStart)return;void act('propose-placement',{worksiteId:site,membershipId:worker,startsAt:assignmentStart+'T00:00:00.000Z'})}}>
 <h3>{tx('placement')}</h3><label className="field-label">{tt('workerRef')}<select value={canPropose?worker:''} disabled={busy} onChange={e=>setWorker(e.target.value)}><option value="">{tt('choose')}</option>{placementWorkers.map(w=><option key={w.membershipId} value={w.membershipId}>{label(w.membershipId,false)}</option>)}</select></label><label className="field-label">{tx('starts')}<input type="date" required value={assignmentStart} disabled={busy} onInput={e=>setAssignmentStart(e.currentTarget.value)} onChange={e=>setAssignmentStart(e.target.value)}/></label><button className="button button--outline button--full" disabled={busy||!canPropose||!assignmentStart}>{tx('propose')}</button></form>:<p>{emptyPlacement}</p>)}
 {!own&&!factoryAdmin&&!leader&&context.placements.map(p=><article className="notice-box" key={p.id}><p>{context.sites.find(s=>s.id===p.worksiteId)?.name??p.worksiteId}</p><p>{organizationLabel(p.membershipId)} / {label(p.membershipId)}</p><p>{tx(p.state)} · {new Date(p.startsAt).toLocaleDateString()}</p>{context.role==='factory_admin'&&p.state==='pending'&&<button className="button button--primary button--full" disabled={busy} onClick={()=>void act('approve-placement',{worksiteId:p.worksiteId,id:p.id,confirmed:true})}>{tx('approvePlacement')}</button>}{p.state!=='revoked'&&<button className="button button--outline button--full" disabled={busy} onClick={()=>void act('revoke-placement',{worksiteId:p.worksiteId,id:p.id})}>{tx('revoke')}</button>}</article>)}
 {editor}
 <h3>{tt('shifts')}</h3>{(factoryAdmin||leader)&&!visibleShifts.length&&<p>{tx('siteHoursEmpty')}</p>}
 {visibleShifts.map(s=>{const proposal=leader&&!s.sent&&correctable(s)?nfcScheduleCorrection(s.data):undefined;return <article className="notice-box" key={s.id} id={'shift-'+s.id} tabIndex={-1} style={{scrollMarginTop:'5rem'}}><h3>{s.data.localDate}{!focus&&<> · {context.sites.find(w=>w.id===s.worksite_id)?.name}</>}</h3><strong>{s.data.nfcPresence==='pending'?presencePendingLabel(locale):!s.sent&&s.tentative===true?copy.provisional:tx(s.sent?'sent':s.state)}</strong><p>{s.data.startTime}–{s.data.endTime} · {minutesLabel(s.data.paidMinutes)}</p>{!focus&&<p>{organizationLabel(s.membership_id)} / {label(s.membership_id)}</p>}{s.data.comment&&<p>{s.data.comment}</p>}<ShiftEntryTiming value={s.data.entryTiming} language={i18n.language}/>{(s.data.nfcTaps||s.data.nfcOffline)&&<details className="leader-team__person-actions"><summary>{personWords.scans}</summary><NfcTapDetails data={s.data}/></details>}{leader&&s.reviewRequest&&<p><strong>{t('factoryHours.needs-review')}:</strong> {s.reviewRequest}</p>}<ShiftDayBadge mark={dayMarks.get(s.id)} language={i18n.language} site={context.sites.find(w=>w.id===s.worksite_id)?.name}/>
 {!s.sent&&<>{leader&&!embeddedWorker&&s.data.nfcPresence==='pending'&&<ForemanAttendanceLink className="button button--outline" to={'/workspace/'+organizationId+'/factory-timecards?view=attendance&site='+s.worksite_id+'&day='+s.data.localDate+'#factory-attendance'}>{copy.presence}</ForemanAttendanceLink>}
 {leader&&needsForemanReview(s)&&reviewRequestOpen(s)&&!reviewRequestDeclined(s)&&!hasForemanObservation(s)&&<Link className="button button--outline" to={foremanReviewPath(organizationId)+'#factory-review-'+s.id}>{t('nav.foremanReview')}</Link>}
 {leader&&needsForemanReview(s)&&!reviewRequestOpen(s)&&!reviewRequestDeclined(s)&&<>
  <button className="button button--primary" disabled={busy||!(Date.parse(s.data.endAt)<=now)} onClick={()=>{
   if(!(Date.parse(s.data.endAt)<=Date.now())||s.tentative===true&&!window.confirm(copy.verifyPrompt))return;
   void act('review',{worksiteId:s.worksite_id,id:s.id,revision:s.revision,...(s.tentative===true?{confirmed:true}:{})});
  }}>{s.tentative===true?copy.verifyActual:tx('review')}</button>
  {!(Date.parse(s.data.endAt)<=now)&&<p role="status">{copy.reviewAfterEnd}</p>}</>}
 {own&&s.state==='needs-confirmation'&&<><button className="button button--primary" disabled={busy} onClick={()=>void act('confirm',{worksiteId:s.worksite_id,id:s.id,revision:s.revision})}>{tx('confirm')}</button><label className="field-label">{tx('disputeReason')}<small className="muted-copy">{t('hostedPrivacy.noteHint')}</small><input value={note} maxLength={500} disabled={busy} onChange={e=>setNote(e.target.value)}/></label><button className="button button--outline" disabled={busy||note.trim().length<2} onClick={()=>void act('dispute',{worksiteId:s.worksite_id,id:s.id,revision:s.revision,note})}>{tx('dispute')}</button></>}
 {(leader&&(correctable(s)||pendingPresence(s)))&&<button type="button" className="button button--outline" disabled={busy} onClick={()=>edit(s)}>{tt('edit')}</button>}
 {proposal&&<button type="button" className="button button--outline" disabled={busy} onClick={()=>edit(s,proposal)}>{applyScheduleLabel}</button>}</>}
 {!(own&&readOnlyWorker)&&<button className="button button--outline" disabled={busy} onClick={()=>void act('history',{worksiteId:s.worksite_id,id:s.id})}>{tt('history')}</button>}</article>})}
 </>}
 {leaderSection!=='hours'&&!foremanTimesheets&&['agency_admin','team_leader','factory_admin'].includes(context.role)&&<>{!archiveOnly&&<h3>{tx(leader||factoryAdmin?'sent':'received')}</h3>}{!context.archive.some(a=>!site||a.worksiteId===site)&&<p>{tt('noArchive')}</p>}{context.archive.filter(a=>!site||a.worksiteId===site).map(a=><article className="notice-box" key={a.id}><h3>{a.snapshot.factoryName} · {a.snapshot.worksiteName}</h3><p>{a.dateFrom} - {a.dateTo} · {tx(leader||factoryAdmin?'sent':'received')}</p><p>{a.snapshot.agencyName} · {minutesLabel(a.snapshot.paidMinutes)}</p><button className="button button--outline" disabled={busy} onClick={()=>void act('read/'+a.id)}>{tt('open')}</button></article>)}
 </>}
 {leaderSection!=='hours'&&snapshot&&<TimecardReportDrawer snapshot={snapshot} sent={leader||factoryAdmin} onClose={()=>setSnapshot(undefined)}
  csv={blob?{url:blob,filename:'Timeax-factory-'+snapshot.dateFrom+'-'+snapshot.dateTo+'.csv'}:undefined}/>}
 {history&&<section className="notice-box"><h3>{tt('history')}</h3>{history.map((e,i)=><p key={i}>{tx(e.action)}: {e.after?.data?.startTime}–{e.after?.data?.endTime} · {e.note}</p>)}</section>}
 </>}
 {foremanTimesheets&&expectedMembershipId&&!['login','denied'].includes(status)&&<ForemanReceiptHistory key={organizationId+':'+expectedMembershipId+':'+site+':'+revision+':'+refresh}
  organizationId={organizationId} membershipId={expectedMembershipId} worksiteId={site} busy={busy||status!=='ready'} onOpen={id=>void act('read/'+id)}/>}
 {notice&&(!embeddedWorker||notice!=='saved')&&<p role={notice==='saved'?'status':'alert'}>{notice==='saved'?tx('saved'):notice==='outside-assignment-period'?workerShiftCopy(i18n.language).outsideAssignment:notice==='entry-mode'?copy.modeHelp:notice==='active-shift'?removalCopy.open:tt(['login','denied','invalid','conflict','period-closed'].includes(notice)?notice:'uncertain')}{notice==='unresolved'&&' '+tx('unresolved')}</p>}
 <button className="button button--outline button--full" disabled={busy||status==='checking'} onClick={()=>setRefresh(n=>n+1)}>{tt('refresh')}</button>
 </section>;
}
export function FactoryTimecardsPage(){
 const {t}=useTranslation(),loc=useLocation(),org=loc.pathname.match(/^\/workspace\/([0-9a-f-]+)\/factory-timecards$/)?.[1];const [revision,setRevision]=useState(0),[access,setAccess]=useState(0);
 return <RegistrationFrame title={t('factoryHours.title')} lead={t('factoryHours.lead')}>
 {!isWorkerLocal()&&<><PrivateAccess onOpened={()=>{setAccess(n=>n+1);setRevision(n=>n+1)}}/><StagingSessionPanel key={access} guided purpose="existing" audience="workspace" onChanged={()=>setRevision(n=>n+1)}/></>}
 {org&&<><FactoryTimecardsPanel organizationId={org} revision={revision}/><Link to={'/workspace/'+org}>{t('timecards.back')}</Link></>}
 </RegistrationFrame>;
}
