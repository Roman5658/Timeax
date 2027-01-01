import {receiptInputsFromSharedRates,receiptSingleRateMonth,receiptWagePreview,receiptWageScope,type ReceiptWageInput} from './received-wage-preview';
import {confirmedShiftCancellation,staffCancelCopy,StaffShiftCancel} from './StaffShiftCancel';
import {payrollWorkspaceCopy} from './payroll-workspace-copy';
import {useEffect,useId,useMemo,useState,useRef,type ReactNode} from 'react';
import {ClipboardList,FileSpreadsheet} from 'lucide-react';
import {Link,useLocation} from 'react-router-dom';
import {factoryReceiptTarget} from './factory-receipt-notice.ts';
import {loadFactoryReceiptPage,parseAgencyReceiptDetail,type FactoryReceiptCursor,type FactoryReceiptHistoryPage} from './factory-receipt-history.ts';
import {useTranslation} from 'react-i18next';
import {useMemberNames} from './MemberNames';
import {agencyPeriodToday,agencyPeriodBounds,agencyPeriodOverlaps,agencyShiftGroups,weekdays,type AgencyPeriodKind} from './agency-hours-scope';
import {readWithRetry} from './retry-read';
import {useAutoRetryWake} from './auto-retry';
import {AgencyReceiptReconciliation,receiptReconcileWords} from './AgencyReceiptReconciliation';
import {receivedPayrollScopes} from './received-payroll-scope';
import {AgencySiteSheetsHistory,ChooseOneSiteToSave,SaveAgencySiteSheet,SavedAgencySiteActions} from './AgencyProductionSheets';
import {agencySiteReport,loadAgencySiteSheet,type SavedAgencySiteSheet} from './agency-site-sheets';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {TimecardReportDrawer} from './TimecardReportDrawer';
import {agencyTimecardsCopy} from './agency-timecards-copy';
import {factoryMonthlyCopy} from './factory-monthly-copy';
import {factoryShiftReview} from './timecard-document';
import {factoryMonthlyReport} from './factory-monthly-report';
import {shiftDayMarks} from './shift-day-marks';
import {ShiftDayBadge} from './ShiftDayBadge';
import {NfcTapDetails} from './NfcTapDetails';
import {timecardCall,parseTimecards,parseExactInternalSnapshot,minutesLabel,type TimecardContext,type ShiftData,type TimecardShift} from './timecards';
import {factoryHoursCall,parseFactoryHours,parseFactorySnapshot,type FactoryHoursContext} from './factory-timecards';
import {liveTimekeepingReport,type AgencyTimecardSnapshot,type FactoryMonthlyReport,type TimecardReport} from './timecard-document';
import {factoryCall,parseSetupContext} from './factory-enrollment';
import {productionTimecardExport} from './timecard-production-export';
import {timecardWorkbookCopy} from './timecard-workbook-copy';
import {archivePageWords,useInternalArchive} from './internal-timecard-archive';
import {useTeam} from './team-workflow';
import {scopedReportedAbsences} from './live-timecard-absences';
import {readIssuedArchiveAmounts} from './issued-archive-amounts-client';
import type {IssuedArchiveAmounts} from './issued-archive-amounts';
import {agencyPayEstimates,payEstimateScopeIsFullMonth} from './agency-pay-estimate';
import {loadPayEstimateSettings,type PayEstimateSetting} from './pay-estimate-settings';
import {payEstimateCopy} from './pay-estimate-copy';
import '../styles/timecards.css';
import '../styles/agency-hours.css';

const factoryAttentionText={"ru":["Что требует внимания","Руководитель ещё не отправил табель","Смены требуют проверки на производстве","Табели ждут подтверждения компании","Требуется сверка перед расчётом","Нет действий на этот период","Открыть и проверить"],"pl":["Wymaga uwagi","Brygadzista jeszcze nie wysłał ewidencji","Zmiany do sprawdzenia w zakładzie","Ewidencje czekają na zatwierdzenie firmy","Wymagana weryfikacja przed rozliczeniem","Brak działań w tym okresie","Otwórz i sprawdź"],"uk":["Потребує уваги","Керівник ще не надіслав табель","Зміни потребують перевірки на виробництві","Табелі очікують підтвердження компанії","Потрібна звірка перед розрахунком","Немає дій за цей період","Відкрити й перевірити"],"en":["Needs attention","Foreman hasn’t sent the timesheet yet","Shifts to check at the factory","Timesheets awaiting company approval","Check actual hours before payroll","Nothing to do for this period","Open and review"]} as const;
const factoryReceiptPageText={
 pl:['Poprzednie 10','Następne 10','Nie udało się wczytać historii przekazań.'],
 ru:['Предыдущие 10','Следующие 10','Не удалось загрузить историю поступлений.'],
 uk:['Попередні 10','Наступні 10','Не вдалося завантажити історію надходжень.'],
 en:['Previous 10','Next 10','Could not load receipt history.'],
} as const;
const monthlyAgencyCopy={
 pl:['Zbiorcza ewidencja miesięczna','Jedno zestawienie ze wszystkich połączonych zakładów w wybranym miesiącu. Przekazania z zakładów są w historii.','Otwórz zbiorczą ewidencję','Przekazania z zakładów i historia','Te filtry nie zmieniają zbiorczej ewidencji.','Sprawdź przekazania','Brak zmian w wybranym miesiącu.'],
 ru:['Общий месячный табель','Все подключённые производства за выбранный месяц в одном табеле. Отдельные документы руководителей остаются в истории.','Открыть общий табель','Поступления от заводов и история','Эти фильтры не меняют общий табель.','Проверить поступления','За выбранный месяц пока нет смен.'],
 uk:['Загальний місячний табель','Усі підключені виробництва за вибраний місяць в одному табелі. Окремі документи керівників залишаються в історії.','Відкрити загальний табель','Надходження з виробництв та історія','Ці фільтри не змінюють загальний табель.','Перевірити надходження','За вибраний місяць змін ще немає.'],
 en:['Consolidated monthly timesheet','One timesheet for all connected factories in the selected month. Individual foreman submissions remain in the history.','Open consolidated timesheet','Factory submissions and history','These filters do not change the consolidated timesheet.','Review submissions','No shifts for the selected month yet.']
} as const;
export type FactoryMonthlyActionsScope={
 organizationId:string;month:string;report:FactoryMonthlyReport|undefined;location:'card'|'drawer';
 pendingReceiptCount:number;needsReconciliationCount:number;unsubmittedShiftCount:number;busy:boolean;
 refresh:()=>void;showDeliveries:()=>void;
};
const payrollMonthWords={"ru":["К расчёту за месяц","Перед расчётом проверь полученные часы.","Открыть поступления","Дождись передач новых смен или проверь часы в истории.","Месяц закрывается для работника при выдаче расчётки. Ставку и вычеты можно сохранить в черновике заранее."],"pl":["Rozlicz miesiąc","Przed rozliczeniem sprawdź dostarczone godziny.","Otwórz dostawy","Poczekaj na przekazanie nowych zmian lub sprawdź godziny w historii.","Miesiąc pracownika zamyka się przy wystawieniu paska. Stawkę i potrącenia możesz wcześniej zapisać w szkicu."],"uk":["До розрахунку за місяць","Перед розрахунком перевір отримані години.","Відкрити надходження","Дочекайся передачі нових змін або перевір години в історії.","Місяць для працівника закривається під час видачі листка. Ставку й утримання можна зберегти в чернетці заздалегідь."],"en":["Open monthly payroll","Check the received hours before payroll.","Open deliveries","Wait for newly recorded shifts to be sent or review hours in the history.","A worker’s month closes when the payslip is issued. You can save the rate and deductions in a draft first."]} as const;
type RenderFactoryMonthlyActions=(scope:FactoryMonthlyActionsScope)=>ReactNode;
function FactoryMonthlyActions({scope,language}:{scope:FactoryMonthlyActionsScope;language:string}){
 const {organizationId,month,report,location,pendingReceiptCount,unsubmittedShiftCount,busy,showDeliveries}=scope;
 const [pay,review,history,waiting,closing]=payrollMonthWords[language.split('-')[0] as keyof typeof payrollMonthWords]??payrollMonthWords.en;
 if(!report?.rows.length&&!pendingReceiptCount&&!unsubmittedShiftCount)return null;
 if(pendingReceiptCount||unsubmittedShiftCount)return <div className="notice-box">
  <p>{pendingReceiptCount?review:waiting}</p>
  {pendingReceiptCount>0&&<button type="button" className="button button--outline" disabled={busy} onClick={showDeliveries}>{history}</button>}
 </div>;
 return <div className="timecards-row">
  <Link className="button button--primary" to={'/workspace/'+organizationId+'/payslips?factoryMonth='+encodeURIComponent(month)}
   aria-disabled={busy} onClick={e=>{if(busy)e.preventDefault()}}>{pay}</Link>
  {location==='drawer'&&<small>{closing}</small>}
 </div>;
}
type Source='internal'|'factory';
type Copy=ReturnType<typeof agencyTimecardsCopy>;
type CloseTarget={worksiteId:string;name:string;dateFrom:string;dateTo:string};
function receiptApprovalCopy(language:string){
 return ({
  pl:{pending:'Oczekuje na zatwierdzenie agencji',approved:'Zatwierdzono w agencji',hint:'Sprawdź i zatwierdź otrzymane godziny na potrzeby zbiorczej ewidencji miesięcznej.',confirm:'Zatwierdź ewidencję',error:'Nie udało się potwierdzić zapisu. Sprawdź stan ewidencji przed ponowną próbą.'},
  ru:{pending:'Ждёт подтверждения агентства',approved:'Подтверждён агентством',hint:'Проверьте и подтвердите полученные часы для общего месячного табеля.',confirm:'Подтвердить табель',error:'Не удалось подтвердить сохранение. Проверь статус табеля перед повторной попыткой.'},
  uk:{pending:'Очікує підтвердження агенції',approved:'Підтверджено агенцією',hint:'Перевірте й підтвердьте отримані години для загального місячного табеля.',confirm:'Підтвердити табель',error:'Не вдалося підтвердити збереження. Перевір стан табеля перед повторною спробою.'},
  en:{pending:'Awaiting agency approval',approved:'Approved by agency',hint:'Review and approve the received hours for the consolidated monthly timesheet.',confirm:'Approve timesheet',error:'Could not confirm the save. Check the timesheet status before trying again.'}
 } as const)[language.split('-')[0] as 'pl'|'ru'|'uk'|'en']??{pending:'Awaiting agency approval',approved:'Approved by agency',hint:'Review and approve the received hours for the consolidated monthly timesheet.',confirm:'Approve timesheet',error:'Could not confirm the save.'};
}
const returnReceiptCopy={
 ru:['Вернуть руководителю на перепроверку','Что нужно перепроверить?','Табель возвращён руководителю. Исправленные часы можно будет принять после повторной отправки.','Возвращён на перепроверку','Не удалось вернуть табель. Проверь его статус и попробуй снова.','Причина возврата','Пока руководитель не отправит исправленный табель, возвращённые часы нельзя включить в расчёт.'],
 pl:['Zwróć brygadziście do ponownej weryfikacji','Co trzeba sprawdzić ponownie?','Ewidencja wróciła do brygadzisty. Poprawione godziny można zatwierdzić po ponownym przesłaniu.','Zwrócono do weryfikacji','Nie udało się zwrócić ewidencji. Sprawdź jej status i spróbuj ponownie.','Powód zwrotu','Zwrócone godziny można rozliczyć po ponownym przesłaniu poprawionej ewidencji.'],
 uk:['Повернути керівнику на повторну перевірку','Що потрібно перевірити повторно?','Табель повернуто керівнику. Виправлені години можна буде прийняти після повторного надсилання.','Повернуто на перевірку','Не вдалося повернути табель. Перевір його статус і спробуй ще раз.','Причина повернення','Повернені години можна розрахувати після повторного надсилання виправленого табеля.'],
 en:['Return to foreman for review','What needs to be reviewed?','The timesheet was returned to the foreman. Corrected hours can be approved after resubmission.','Returned for review','Could not return the timesheet. Check its status and try again.','Return reason','Returned hours cannot be included in payroll until the corrected timesheet is resubmitted.'],
} as const;
type DocumentRow={id:string;name:string;worksiteId:string;dateFrom:string;dateTo:string;paidMinutes:number;factoryName?:string;factoryId?:string;agencyApproval?:'pending'|'approved'|'returned'|null;returnReason?:string;reconcileRows?:string[];needsReconciliation?:boolean};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
export function AgencyTimecardsPanel({organizationId,internalEnabled,factoryEnabled,initialSource='internal',reviewPanel,estimatesEnabled=false,payslipsEnabled=false,onFactoryReceiptOpened,renderFactoryMonthlyActions}:{
  organizationId:string; internalEnabled:boolean; factoryEnabled:boolean; initialSource?:Source;reviewPanel?:ReactNode; estimatesEnabled?:boolean;payslipsEnabled?:boolean;onFactoryReceiptOpened?:(id:string)=>void|Promise<void>;renderFactoryMonthlyActions?:RenderFactoryMonthlyActions;
}){
  const {t,i18n}=useTranslation(),c=agencyTimecardsCopy(i18n.language);
  const [selected,setSelected]=useState<Source>(initialSource);
  useEffect(()=>setSelected(initialSource),[initialSource]);
  const enabled={internal:internalEnabled,factory:factoryEnabled};
  const source=enabled[selected]?selected:enabled.internal?'internal':'factory';
  if(!internalEnabled&&!factoryEnabled)return <><p role="status">{t('timecards.unavailable')}</p>{reviewPanel}</>;
  return <section className="agency-hours">
    {internalEnabled&&factoryEnabled&&<div className="agency-hours__sources" role="group" aria-label={c.source}>
      <button type="button" className={'button '+(source==='internal'?'button--primary':'button--outline')} aria-pressed={source==='internal'} onClick={()=>setSelected('internal')}>{c.internal}</button>
      <button type="button" className={'button '+(source==='factory'?'button--primary':'button--outline')} aria-pressed={source==='factory'} onClick={()=>setSelected('factory')}>{c.factory}</button>
    </div>}
    <AgencySource key={organizationId+':'+source} organizationId={organizationId} source={source} c={c} reviewPanel={reviewPanel} estimatesEnabled={estimatesEnabled} payslipsEnabled={payslipsEnabled} onFactoryReceiptOpened={onFactoryReceiptOpened} renderFactoryMonthlyActions={renderFactoryMonthlyActions}/>
  </section>;
}

function AgencySource({organizationId,source,c,reviewPanel,estimatesEnabled,payslipsEnabled,onFactoryReceiptOpened,renderFactoryMonthlyActions}:{organizationId:string;source:Source;c:Copy;reviewPanel?:ReactNode;estimatesEnabled:boolean;payslipsEnabled:boolean;onFactoryReceiptOpened?:(id:string)=>void|Promise<void>;renderFactoryMonthlyActions?:RenderFactoryMonthlyActions}){
  const {t,i18n}=useTranslation(),tt=(k:string)=>t('timecards.'+k);
 const {hash,key:routeKey,search:routeSearch}=useLocation(),openedAt=useRef('');
 const anchorMonth=/^20\d{2}-(0[1-9]|1[0-2])$/.test(new URLSearchParams(routeSearch).get('month')??'')?new URLSearchParams(routeSearch).get('month')!:undefined;
  const {value:team}=useTeam(organizationId);
  const [paySettings,setPaySettings]=useState<PayEstimateSetting[]>(),[payUnavailable,setPayUnavailable]=useState(false);
  const wageCopy=payEstimateCopy(i18n.resolvedLanguage||i18n.language||'pl');
  const [loadedData,setData]=useState<TimecardContext|FactoryHoursContext>(),[readStatus,setStatus]=useState('checking'),[revision,setRevision]=useState(0);
  const [site,setSite]=useState(''),[worker,setWorker]=useState(''),[period,setPeriod]=useState(()=>anchorMonth?{...agencyPeriodToday(),kind:'month' as const,month:anchorMonth}:agencyPeriodToday());
  // Only the monthly view may use the month-limited result. Explicit year, day,
  // date-range and all-history views retain the existing full read.
  useEffect(()=>{if(anchorMonth)setPeriod(current=>current.month===anchorMonth&&current.kind==='month'?current:{...current,kind:'month',month:anchorMonth})},[anchorMonth]);
 const monthScope=source==='factory'||period.kind==='month'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(period.month)?period.month:undefined;
  const data=loadedData&&(monthScope?loadedData.scopeMonth===monthScope:!loadedData.scopeMonth)?loadedData:undefined;
  const status=readStatus==='ready'&&!data?'checking':readStatus;
  const [search,setSearch]=useState(''),[days,setDays]=useState<readonly number[]>(weekdays),[detail,setDetail]=useState<string>();
  const dayName=new Intl.DateTimeFormat(i18n.language,{weekday:'long',timeZone:'UTC'});
  const [closeTarget,setCloseTarget]=useState<CloseTarget>(),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[snapshot,setSnapshot]=useState<TimecardReport>(),[excelError,setExcelError]=useState(false),[exporting,setExporting]=useState(false);
  const [exportSite,setExportSite]=useState(''),[siteExporting,setSiteExporting]=useState(false),[siteExportError,setSiteExportError]=useState('');
  const pending=useRef<AbortController|null>(null);
  const [approvalError,setApprovalError]=useState(false);
  const [returnReason,setReturnReason]=useState<string>(),[returnError,setReturnError]=useState(false),[returnedNotice,setReturnedNotice]=useState(false);
  const returnWords=returnReceiptCopy[i18n.language.split('-')[0] as keyof typeof returnReceiptCopy]??returnReceiptCopy.en;
  async function returnReceipt(id:string,reason:string){
   if(pending.current||!Array.isArray(factory?.returnedReceipts)||openReceipt?.id!==id||openReceipt.agencyApproval!=='pending'||reason.trim().length<2||reason.trim().length>500)return;
   const controller=new AbortController();pending.current=controller;setBusy(true);setReturnError(false);
   const deadline=window.setTimeout(()=>controller.abort(),15000);
   try{
    const reply=await factoryHoursCall(organizationId,'return-receipt',{receiptId:id,reason:reason.trim()},controller.signal) as {ok?:boolean;receiptId?:string;status?:string};
    if(reply.ok!==true||reply.receiptId!==id||reply.status!=='returned')throw Error('uncertain');
    if(controller.signal.aborted)return;
    setSnapshot(undefined);setSnapshotId(undefined);setOpenFactoryDocument(undefined);setReturnReason(undefined);setReturnedNotice(true);
    setRevision(n=>n+1);setReceiptRevision(n=>n+1);
   }catch{if(pending.current===controller){setReturnError(true);setReceiptRevision(n=>n+1)}}
   finally{window.clearTimeout(deadline);if(pending.current===controller){pending.current=null;setBusy(false)}}
  }
  const [deliveriesOpen,setDeliveriesOpen]=useState(false),deliveriesId=useId();
  const approvalWords=receiptApprovalCopy(i18n.resolvedLanguage||i18n.language);
  const [snapshotId,setSnapshotId]=useState<string>(),[openFactoryDocument,setOpenFactoryDocument]=useState<DocumentRow>();
  const [receiptWageDraft,setReceiptWageDraft]=useState<{scope:string;membership:string;inputs:Map<string,ReceiptWageInput>}>();
  const [savedSite,setSavedSite]=useState<SavedAgencySiteSheet>(),[siteSheetRevision,setSiteSheetRevision]=useState(0);
  const openPreview=(value:TimecardReport)=>{setSavedSite(undefined);setSnapshotId(undefined);setSnapshot(value)};
  const openSavedSite=(value:SavedAgencySiteSheet)=>{setSnapshotId(undefined);setSavedSite(value);setSnapshot(agencySiteReport(value))};
  const savedSiteLoaded=async(id:string)=>{
   setSiteSheetRevision(n=>n+1);
   const controller=new AbortController();if(pending.current)return;
   pending.current=controller;setBusy(true);
   try{const item=await loadAgencySiteSheet(organizationId,id,AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]));if(!controller.signal.aborted)openSavedSite(item)}
   catch{if(!controller.signal.aborted)setNotice('unavailable')}
   finally{if(pending.current===controller){pending.current=null;setBusy(false)}}
  };
  const [cancelNotice,setCancelNotice]=useState(false);
  const [history,setHistory]=useState<{id:string;revisions:{revision:number;data:ShiftData;reason:string}[]}>();
  const {label,context:names}=useMemberNames(organizationId,revision);
  useEffect(()=>{
    const controller=new AbortController();
    setStatus('checking');setData(undefined);
    // A cold or restarting server can briefly return 502/503. Retry only the read, never a write.
    const promise=readWithRetry<TimecardContext|FactoryHoursContext>(signal=>source==='internal'
      ?timecardCall(organizationId,'context-live',undefined,signal,monthScope).then(v=>{const monthly=parseTimecards(v,organizationId);if((monthly.scopeMonth??undefined)!==monthScope)throw Error('unavailable');return monthly;})
      :factoryHoursCall(organizationId,'context',undefined,signal,{month:period.month}).then(v=>{
       const monthly=parseFactoryHours(v,organizationId);if(monthly.scopeMonth!==period.month)throw Error('unavailable');return monthly;
      }),controller.signal,3);
    void promise.then(result=>{
      if(result.role!=='agency_admin')throw Error('denied');
      if(!controller.signal.aborted){setData(result);setStatus('ready')}
    }).catch(error=>{
      if(!controller.signal.aborted){setData(undefined);setSnapshot(undefined);setStatus(['login','denied'].includes(error.message)?error.message:'unavailable')}
    });
    return ()=>controller.abort();
  },[organizationId,source,revision,monthScope]);
  useAutoRetryWake(readStatus==='unavailable',revision,()=>setRevision(n=>n+1));
  useEffect(()=>()=>pending.current?.abort(),[]);

  const bounds=agencyPeriodBounds(period);
  const periodValid=bounds!==undefined;
  const internal=data&&'worksites' in data?data:undefined;
  const factory=data&&'sites' in data?data:undefined;
  const canReadWages=estimatesEnabled&&data?.role==='agency_admin'&&data.organizationId===organizationId;
  const archiveScopeId=payslipsEnabled&&source==='internal'&&internal?.issuedArchiveAmountsEnabled===true&&internal.role==='agency_admin'&&internal.organizationId===organizationId?internal.membershipId:undefined;
  const [issuedArchive,setIssuedArchive]=useState<{archive:TimecardReport;id:string;member:string;result:IssuedArchiveAmounts|undefined}>();
  const archivedAmounts=issuedArchive?.archive===snapshot&&issuedArchive?.id===snapshotId&&issuedArchive?.member===archiveScopeId?issuedArchive?.result:undefined;
  useEffect(()=>{
   setIssuedArchive(undefined);
   if(!snapshot||!snapshotId||!archiveScopeId)return;
   const pending=new AbortController();
   void readIssuedArchiveAmounts(snapshot,snapshotId,{organizationId,membershipId:archiveScopeId,role:'agency_admin'},pending.signal).then(result=>{
    if(!pending.signal.aborted)setIssuedArchive({archive:snapshot,id:snapshotId,member:archiveScopeId,result});
   });
   return()=>pending.abort();
  },[organizationId,archiveScopeId,snapshot,snapshotId,revision]);
  useEffect(()=>{
   if(!canReadWages){setPaySettings(undefined);return}
   let controller:AbortController|undefined;
   async function reloadWages(){
    controller?.abort();const active=new AbortController();controller=active;
    const deadline=window.setTimeout(()=>{if(!active.signal.aborted){setPayUnavailable(true);active.abort()}},8000);
    setPayUnavailable(false);setPaySettings(undefined);
    try{const values=await loadPayEstimateSettings(organizationId,active.signal);if(!active.signal.aborted)setPaySettings(values)}
    catch{if(!active.signal.aborted)setPayUnavailable(true)}finally{window.clearTimeout(deadline)}
   }
   const onRateChange=(event:Event)=>{
    const org=(event as CustomEvent<{organizationId?:string}>).detail?.organizationId;
    if(!org||org===organizationId)void reloadWages();
   };
   void reloadWages();window.addEventListener('timeax-pay-estimate-settings-changed',onRateChange);
   return()=>{controller?.abort();window.removeEventListener('timeax-pay-estimate-settings-changed',onRateChange)};
  },[organizationId,canReadWages,revision]);
  const ratesLoading=canReadWages&&!paySettings&&!payUnavailable;
  const baseScope={site,bounds,days,search,label,locale:i18n.language};
  const workers=agencyShiftGroups(internal?.shifts??[],{...baseScope,worker:''});
  const matchingWorkers=worker?workers.filter(group=>group.id===worker):workers;
  const detailGroup=matchingWorkers.find(group=>group.id===detail);
  const shiftMarks=useMemo(()=>shiftDayMarks(internal?.shifts??[],row=>row.membershipId),[internal?.shifts]);
  const archive=useInternalArchive(organizationId,internal?.membershipId,revision,source==='internal'&&periodValid&&internal?.archivePageEnabled!==false,
   {site,from:bounds?.from,to:bounds?.to});
  const archiveWords=archivePageWords(i18n.resolvedLanguage||i18n.language);
  const documents:DocumentRow[]=internal?(archive.page?.items??[]).map(row=>({...row,name:row.worksiteName})):
    (factory?.archive??[]).map(row=>({id:row.id,name:row.snapshot.worksiteName,worksiteId:row.worksiteId,dateFrom:row.dateFrom,dateTo:row.dateTo,paidMinutes:row.snapshot.paidMinutes,factoryName:row.snapshot.factoryName,factoryId:row.snapshot.factoryId,agencyApproval:row.agencyApproval,reconcileRows:row.reconcileRows}));
  const receiptDateFrom=bounds?.from,receiptDateTo=bounds?.to;
  const receiptFiltersKey=JSON.stringify([organizationId,site,receiptDateFrom,receiptDateTo]);
  const [receiptNav,setReceiptNav]=useState<{key:string;cursors:(FactoryReceiptCursor|null)[]}>({key:'',cursors:[null]});
  const cursorPath=receiptNav.key===receiptFiltersKey?receiptNav.cursors:[null];
  const receiptCursor=cursorPath.at(-1)??null;
  const receiptRequestKey=JSON.stringify([receiptFiltersKey,receiptCursor]);
  const [receiptPage,setReceiptPage]=useState<{key:string;value:FactoryReceiptHistoryPage}>();
  const [receiptError,setReceiptError]=useState(false),[receiptRevision,setReceiptRevision]=useState(0);
  const page=receiptPage?.key===receiptRequestKey?receiptPage.value:undefined;
  const expectedAgencyMembership=factory?.membershipId;
  useEffect(()=>{
   if(source!=='factory'||!deliveriesOpen||!periodValid||!expectedAgencyMembership)return;
   const controller=new AbortController();
   setReceiptError(false);setReceiptPage(undefined);
   const filters={...(site?{worksiteId:site}:{}),...(receiptDateFrom&&receiptDateTo?{dateFrom:receiptDateFrom,dateTo:receiptDateTo}:{})};
   void readWithRetry(signal=>loadFactoryReceiptPage(organizationId,'agency_admin',filters,receiptCursor,signal),controller.signal,3).then(value=>{
    if(value.membershipId!==expectedAgencyMembership)throw Error('denied');
    if(!controller.signal.aborted)setReceiptPage({key:receiptRequestKey,value});
   }).catch(()=>{if(!controller.signal.aborted)setReceiptError(true)});
   return()=>controller.abort();
  },[organizationId,source,deliveriesOpen,periodValid,expectedAgencyMembership,site,receiptDateFrom,receiptDateTo,receiptRequestKey,receiptRevision]);
  const historyDocuments:DocumentRow[]=page?.items.map(r=>({id:r.id,name:r.worksiteName,worksiteId:r.worksiteId,dateFrom:r.dateFrom,
   dateTo:r.dateTo,paidMinutes:r.paidMinutes,factoryName:r.factoryName,factoryId:r.factoryId,agencyApproval:r.agencyApproval,returnReason:r.returnReason,
   needsReconciliation:r.needsReconciliation}))??[];
  const openReceipt=openFactoryDocument?.id===snapshotId?openFactoryDocument:undefined;
  const currentWageScope=source==='factory'&&expectedAgencyMembership&&snapshot&&openReceipt&&
   (openReceipt.agencyApproval==='approved'||openReceipt.agencyApproval===null)?receiptWageScope(snapshot,openReceipt.id):undefined;
  const exactReceiptInputs=(report:TimecardReport,id:string)=>{
   const key=receiptWageScope(report,id),draft=receiptWageDraft;
   const local=draft&&draft.scope===key&&draft.membership===expectedAgencyMembership?draft.inputs:new Map<string,ReceiptWageInput>();
   return canReadWages?receiptInputsFromSharedRates(report,paySettings??[],local):local;
  };
  const sharedReceipt=canReadWages&&!!currentWageScope;
  const receiptWage=currentWageScope&&expectedAgencyMembership&&snapshot&&openReceipt&&(!sharedReceipt||receiptSingleRateMonth(snapshot))?{
   inputs:exactReceiptInputs(snapshot,openReceipt.id),sharedRate:sharedReceipt?true as const:undefined,
   change:(id:string,value:ReceiptWageInput)=>setReceiptWageDraft(previous=>({scope:currentWageScope,membership:expectedAgencyMembership,
    inputs:new Map(previous?.scope===currentWageScope&&previous.membership===expectedAgencyMembership?previous.inputs:[]).set(id,sharedReceipt?{rate:'',deduction:value.deduction}:value)}))
  }:undefined;
  const sharedFactoryWage=sharedReceipt||snapshot?.source==='factory-monthly'&&!savedSite;

  const sites=source==='internal'?new Map([...(internal?.archiveSites??[]).map(s=>[s.id,s.name] as const),...(internal?.worksites??[]).map(s=>[s.id,s.name] as const)]):new Map([...(factory?.sites??[]).map(s=>[s.id,s.name] as const),...documents.map(d=>[d.worksiteId,d.name] as const),...historyDocuments.map(d=>[d.worksiteId,d.name] as const)]);
  const liveFactory=(factory?.liveAgencyShifts??[]).filter(row=>(!site||row.worksite_id===site)&&
    agencyPeriodOverlaps(row.data.localDate,row.data.localDate,bounds)).sort((a,b)=>b.data.localDate.localeCompare(a.data.localDate)||
    b.data.startTime.localeCompare(a.data.startTime)||a.id.localeCompare(b.id));
  const factoryWorkers=[...new Set(liveFactory.map(row=>row.membership_id))].sort((a,b)=>label(a).localeCompare(label(b),i18n.language));
  const visibleFactory=worker?liveFactory.filter(row=>row.membership_id===worker):liveFactory;
  const filteredDocuments=source==='factory'?historyDocuments:documents;
  const factoryAttention=factoryAttentionText[i18n.language.split('-')[0] as keyof typeof factoryAttentionText]??factoryAttentionText.en;
  const waitingForForeman=visibleFactory.filter(s=>factoryShiftReview(s)==='checked-unsent').length;
  const pendingAtFactory=visibleFactory.length-waitingForForeman;
  const scopedNames=useMemo(()=>new Map(names?.workers.filter(w=>w.organizationId===organizationId).map(w=>[w.membershipId,w])),[names,organizationId]);
  const ownedInternalSites=new Set([...(internal?.worksites??[]),...(internal?.archiveSites??[])].map(w=>w.id));
  const absences=internal?scopedReportedAbsences(team,{organizationId,membershipId:internal.membershipId,
   allowedSiteIds:ownedInternalSites,site,worker,bounds,days,search,label,language:i18n.language})?.map(a=>({...a,name:label(a.membershipId)})):undefined;
  const reportLabel=(id:string)=>{
   const entry=scopedNames.get(id);return entry?{...entry,source:'current' as const}:undefined;
  };
  const locale=i18n.resolvedLanguage||i18n.language||'pl';
  const receiptPageWords=factoryReceiptPageText[locale.split('-')[0] as keyof typeof factoryReceiptPageText]??factoryReceiptPageText.en;
  const factoryCopy=factoryMonthlyCopy(locale);
  const [monthTitle,monthHint,openMonth,deliveriesTitle,deliveriesHint,checkDeliveries,emptyMonth]=monthlyAgencyCopy[locale.split('-')[0] as keyof typeof monthlyAgencyCopy]??monthlyAgencyCopy.en;
  const monthBounds=agencyPeriodBounds({...period,kind:'month'});
  const monthDocuments=source==='factory'&&monthBounds?documents.filter(d=>agencyPeriodOverlaps(d.dateFrom,d.dateTo,monthBounds)):[];
  const pendingMonthDocuments=monthDocuments.filter(d=>d.agencyApproval==='pending');
  const pendingAgencyReceipts=pendingMonthDocuments.length;
  const checkBeforePayroll=pendingMonthDocuments.filter(d=>d.reconcileRows?.length).length;
  const unsubmittedShiftCount=(factory?.liveAgencyShifts??[]).filter(s=>!s.sent&&s.data.localDate.startsWith(period.month+'-')).length;
  const monthlyFactoryReport=factory?factoryMonthlyReport(factory,organizationId,period.month,monthTitle,reportLabel):undefined;
  const showDeliveries=()=>{
   setSnapshot(undefined);setSnapshotId(undefined);setSite('');setWorker('');setPeriod(current=>({...current,kind:'month'}));
   setDeliveriesOpen(true);requestAnimationFrame(()=>document.getElementById(deliveriesId)?.scrollIntoView?.({block:'start'}));
  };
  const [monthlyRateSaving,setMonthlyRateSaving]=useState(false);
  const monthlyActions=(location:'card'|'drawer',report=monthlyFactoryReport)=>payslipsEnabled&&monthBounds?
   (renderFactoryMonthlyActions??(scope=><FactoryMonthlyActions scope={scope} language={locale}/>))({organizationId,month:period.month,report,location,pendingReceiptCount:pendingMonthDocuments.length,
    needsReconciliationCount:pendingMonthDocuments.filter(d=>d.reconcileRows?.length).length,unsubmittedShiftCount,busy:busy||monthlyRateSaving,
    refresh:()=>setRevision(n=>n+1),showDeliveries}):null;
  useEffect(()=>{
   if(source!=='factory')return;
   const onFocus=()=>{if(!pending.current&&!document.hidden)setRevision(n=>n+1)};
   window.addEventListener('focus',onFocus);
   return()=>window.removeEventListener('focus',onFocus);
  },[source]);
  const report=internal?liveTimekeepingReport(internal,matchingWorkers,bounds,c.selectSite,reportLabel,absences):undefined;
  const workerReport=internal&&detailGroup
   ?liveTimekeepingReport(internal,[detailGroup],bounds,c.selectSite,reportLabel,absences?.filter(a=>a.membershipId===detailGroup.id))
   :undefined;
  // A single-site filter is equivalent to all internal sites only when the data has no other site rows in that month.
  const onlySite=!!site&&internal?.worksites.length===1&&internal.worksites[0].id===site&&
   !internal.shifts.some(s=>s.worksiteId!==site&&s.data.localDate.startsWith(period.month));
  const fullWageMonth=payEstimateScopeIsFullMonth({kind:period.kind,month:period.month,site:onlySite?'':site,days,search});
  const wageEstimates=canReadWages&&paySettings&&report?agencyPayEstimates(report,paySettings,fullWageMonth):undefined;
  const pay=canReadWages?{settings:paySettings,unavailable:payUnavailable,onSaved:(setting:PayEstimateSetting)=>{
    setPaySettings(previous=>[...(previous??[]).filter(row=>row.workerId!==setting.workerId||row.effectiveMonth!==setting.effectiveMonth),setting]);
  }}:undefined;
  // Don't silently apply screen-only employee/search/weekday filters to the whole site archive.
  const archiveBounds=bounds&&period.kind!=='year'?{from:bounds.from,to:[bounds.to,agencyPeriodToday().date].sort()[0]}:null;
  const archiveScope=!!archiveBounds&&archiveBounds.from<=archiveBounds.to&&days.length===weekdays.length&&!search.trim()&&!worker;
  const archiveSite=site||(internal?.worksites.length===1?internal.worksites[0].id:'');
  const closingSite=internal?.worksites.find(w=>w.id===archiveSite);
  const canArchive=source==='internal'&&archiveScope&&!!closingSite&&
   workers.some(g=>g.rows.some(row=>row.worksiteId===archiveSite&&row.state==='recorded'&&row.data.localDate<=archiveBounds!.to));

  function requestSave(){
    if(!canArchive||!archiveBounds||!closingSite)return;
    setNotice('');setCloseTarget({worksiteId:closingSite.id,name:closingSite.name,dateFrom:archiveBounds.from,dateTo:archiveBounds.to});
  }
  const saveButton=canArchive?<button type="button" className="button button--outline" disabled={busy} onClick={requestSave}>{tt('saveTimecard')}</button>:null;
  const payslipLink=(id:string)=>'/workspace/'+organizationId+'/payslips?timecard='+encodeURIComponent(id);

  async function approveReceipt(id:string,actualEnds?:Record<string,string>){
   if(pending.current||source!=='factory'||!factory||openReceipt?.id!==id||openReceipt.agencyApproval!=='pending')return;
   const controller=new AbortController();pending.current=controller;setBusy(true);setApprovalError(false);
   try{
    const result=await factoryHoursCall(organizationId,'approve-receipt',{id,confirmed:true,...(actualEnds?{actualEnds}:{})},controller.signal) as {id?:string;state?:string;approvedAt?:string;snapshot?:unknown};
    if(result?.id!==id||result.state!=='approved'||!Number.isFinite(Date.parse(result.approvedAt??'')))throw Error('uncertain');
    const updated=result.snapshot===undefined&&!actualEnds?undefined:parseFactorySnapshot(result.snapshot);
    const previous=openReceipt;
    if(updated&&(updated.organizationId!==organizationId||updated.worksiteId!==previous.worksiteId||updated.dateFrom!==previous.dateFrom||updated.dateTo!==previous.dateTo))throw Error('uncertain');
    if(!controller.signal.aborted){
     setData(current=>current&&'sites' in current&&current.role==='agency_admin'?{...current,archive:current.archive.map(r=>r.id!==id?r:{...r,reconcileRows:[],agencyApproval:'approved' as const,...(updated?{snapshot:updated}:{})})}:current);
           setOpenFactoryDocument({...previous,agencyApproval:'approved',reconcileRows:[],paidMinutes:updated?.paidMinutes??previous.paidMinutes});
      setReceiptRevision(n=>n+1);
if(updated)setSnapshot(updated);
    }
   }catch{if(!controller.signal.aborted)setApprovalError(true)}
   finally{if(pending.current===controller)pending.current=null;if(!controller.signal.aborted)setBusy(false)}
  }
  async function readFactoryReceipt(id:string,controller:AbortController,expected?:DocumentRow){
    if(!uuid(id))throw Error('invalid');
    const cached=source==='factory'&&factory?.role==='agency_admin'&&factory.organizationId===organizationId
      ?factory.archive.find(row=>row.id===id&&row.agencyId===organizationId):undefined;
    const raw=cached?undefined:await factoryHoursCall(organizationId,'read/'+id,undefined,controller.signal);
    const detail=parseAgencyReceiptDetail(cached?{id,snapshot:cached.snapshot,agencyApproval:cached.agencyApproval??null,reconcileRows:cached.reconcileRows??[],returnReason:cached.returnReason,returnedAt:cached.returnedAt}:raw,organizationId,id);
    const saved=detail.snapshot;
    if(expected&&(saved.worksiteId!==expected.worksiteId||saved.dateFrom!==expected.dateFrom||
     saved.dateTo!==expected.dateTo||saved.factoryId!==expected.factoryId))throw Error('denied');
    return detail;
  }
  async function readDocument(id:string,controller:AbortController,expected?:DocumentRow):Promise<AgencyTimecardSnapshot>{
    if(!uuid(id))throw Error('invalid');
    if(source==='factory')return (await readFactoryReceipt(id,controller,expected)).snapshot;
    const saved=parseExactInternalSnapshot(await timecardCall(organizationId,'read/'+id,undefined,controller.signal),organizationId,id);
    if(expected&&(saved.worksiteId!==expected.worksiteId||saved.dateFrom!==expected.dateFrom||saved.dateTo!==expected.dateTo||
     saved.paidMinutes!==expected.paidMinutes))throw Error('denied');
    return saved;
  }
  async function exportExcel(target:TimecardReport|DocumentRow){
    if(pending.current)return;
    const controller=new AbortController();pending.current=controller;
    setExporting(true);setBusy(true);setExcelError(false);
    try{
      const receipt=source==='factory'&&!('rows' in target)&&(canReadWages||receiptWageDraft)?await readFactoryReceipt(target.id,controller,target):undefined;
      const data='rows' in target?target:receipt?.snapshot??await readDocument(target.id,controller,target);
      const estimateReceipt=!!receipt&&(receipt.agencyApproval==='approved'||receipt.agencyApproval===null);
      const estimatesForReceipt=receipt&&estimateReceipt?receiptWagePreview(data,exactReceiptInputs(data,receipt.id)):undefined;
      const connectedEstimates=canReadWages&&paySettings&&(estimateReceipt||data.source==='factory-monthly')?agencyPayEstimates(data,paySettings):undefined;
      const {downloadAgencyTimecardWorkbook}=await import('./timecard-xlsx');
      const issued='rows' in target||!archiveScopeId?undefined:await readIssuedArchiveAmounts(data,target.id,
       {organizationId,membershipId:archiveScopeId,role:'agency_admin'},controller.signal);
      if(!controller.signal.aborted)await downloadAgencyTimecardWorkbook(data,timecardWorkbookCopy(t,i18n.resolvedLanguage||i18n.language||'pl'),undefined,controller.signal,
       data.source==='internal-live'&&canReadWages?wageEstimates:connectedEstimates,issued,estimatesForReceipt);
    }catch{if(!controller.signal.aborted)setExcelError(true)}
    finally{if(pending.current===controller)pending.current=null;if(!controller.signal.aborted){setBusy(false);setExporting(false)}}
  }
  const productionSites=internal?.worksites??[];
  const productionId=exportSite||site||(productionSites.length===1?productionSites[0].id:'');
  const exportProduction=productionSites.find(w=>w.id===productionId);
  async function downloadProduction(){
   if(pending.current||!internal||!bounds||!exportProduction)return;
   const controller=new AbortController();pending.current=controller;
   setBusy(true);setSiteExporting(true);setSiteExportError('');
   const deadline=window.setTimeout(()=>{controller.abort();setSiteExportError('unavailable');setBusy(false);setSiteExporting(false);if(pending.current===controller)pending.current=null},10000);
   try{
    const setup=parseSetupContext(await factoryCall('context',undefined,controller.signal));
    window.clearTimeout(deadline);
    const locale=i18n.resolvedLanguage||i18n.language||'pl';
    const exportReport=productionTimecardExport(internal,setup,team,exportProduction.id,bounds,label,reportLabel,locale);
    const exportHasWholeSite=internal.worksites.length===1&&internal.worksites[0].id===exportProduction.id&&
     !internal.shifts.some(s=>s.worksiteId!==exportProduction.id&&s.data.localDate.startsWith(period.month));
    const estimates=canReadWages&&paySettings
      ?agencyPayEstimates(exportReport,paySettings,payEstimateScopeIsFullMonth({kind:period.kind,month:period.month,site:exportHasWholeSite?'':exportProduction.id,days:weekdays,search:''})):undefined;
    if(controller.signal.aborted)return;
    const {downloadAgencyTimecardWorkbook}=await import('./timecard-xlsx');
    if(!controller.signal.aborted)await downloadAgencyTimecardWorkbook(exportReport,timecardWorkbookCopy(t,locale),undefined,controller.signal,estimates);
   }catch(error){if(!controller.signal.aborted)setSiteExportError((error as Error).message==='empty'?'empty':'unavailable')}
   finally{window.clearTimeout(deadline);if(pending.current===controller)pending.current=null;if(!controller.signal.aborted){setBusy(false);setSiteExporting(false)}}
  }
  async function act(id:string|null){
    if(pending.current||(!id&&(!closeTarget||!canArchive||!archiveBounds||notice==='uncertain'||
       closeTarget.worksiteId!==archiveSite||closeTarget.dateFrom!==archiveBounds.from||closeTarget.dateTo!==archiveBounds.to)))return;
    const controller=new AbortController();
    pending.current=controller;
    setBusy(true);setNotice('');setSnapshot(undefined);setSavedSite(undefined);
    let closed=false;
    try{
      let documentId=id;
      if(!documentId){
        if(!closeTarget)return;
        const {worksiteId,dateFrom,dateTo}=closeTarget;
        const result=await timecardCall(organizationId,'archive',{worksiteId,dateFrom,dateTo,confirmed:true},controller.signal) as {id?:unknown};
        if(!uuid(result.id))throw Error('uncertain');
        documentId=result.id;
        closed=true;
        if(!controller.signal.aborted){setCloseTarget(undefined);setNotice('closedNotice');setRevision(n=>n+1)}
      }
      const expected=id?(source==='factory'?historyDocuments:documents).find(d=>d.id===id):undefined;
      if(id&&!expected&&source==='internal')throw Error('denied');
      const detail=source==='factory'?await readFactoryReceipt(documentId,controller,expected):undefined;
      const saved=detail?.snapshot??await readDocument(documentId,controller,expected);
      if(!controller.signal.aborted){
       setApprovalError(false);setReturnError(false);setReturnReason(undefined);setReturnedNotice(false);setSnapshotId(documentId);setSnapshot(saved);
       if(detail){const s=detail.snapshot;setOpenFactoryDocument({id:detail.id,name:s.worksiteName,worksiteId:s.worksiteId,
        dateFrom:s.dateFrom,dateTo:s.dateTo,paidMinutes:s.paidMinutes,factoryName:s.factoryName,factoryId:s.factoryId,
        agencyApproval:detail.agencyApproval,returnReason:detail.returnReason,reconcileRows:detail.reconcileRows});void onFactoryReceiptOpened?.(documentId)}
      }
    }catch(error){
      if(!controller.signal.aborted&&!closed){
        const key=(error as Error).message;
        setNotice(['invalid','conflict','period-closed','login','denied'].includes(key)?key:'uncertain');
      }
    }finally{
      if(pending.current===controller)pending.current=null;
      if(!controller.signal.aborted)setBusy(false);
    }
  }
  useEffect(()=>{
    const id=source==='factory'?factoryReceiptTarget(hash):undefined;
    if(!id||status!=='ready'||busy)return;
    const targetKey=routeKey+'/'+organizationId+'/'+id;
    if(openedAt.current===targetKey)return;
    openedAt.current=targetKey;setDeliveriesOpen(true);void act(id);
  },[source,hash,routeKey,organizationId,status,busy]);
  async function readHistory(id:string){
    if(pending.current||!uuid(id))return;
    const controller=new AbortController();pending.current=controller;setBusy(true);setNotice('');setHistory(undefined);
    try{
      const result=await timecardCall(organizationId,'history/'+id,undefined,controller.signal) as {revisions?:unknown};
      if(!Array.isArray(result.revisions)||result.revisions.some(entry=>!entry||!Number.isInteger(entry.revision)||
        typeof entry.reason!=='string'||typeof entry.data?.localDate!=='string'||typeof entry.data.startTime!=='string'||
        typeof entry.data.endTime!=='string'))throw Error('unavailable');
      if(!controller.signal.aborted)setHistory({id,revisions:result.revisions});
    }catch(error){
      if(!controller.signal.aborted)setNotice(['login','denied'].includes((error as Error).message)?(error as Error).message:'unavailable');
    }finally{
      if(pending.current===controller)pending.current=null;
      if(!controller.signal.aborted)setBusy(false);
    }
  }
  const updateFilters=()=>{setCloseTarget(undefined);setWorker('');setHistory(undefined);setDetail(undefined);setNotice('');setExcelError(false);setSiteExportError('')};
  function shiftRow(row:TimecardShift){return <article className="notice-box timecards-row" key={row.id}>
    <strong>{row.worksiteName}</strong>
    <ShiftDayBadge mark={shiftMarks.get(row.id)} language={i18n.resolvedLanguage}/>
    <p>{row.data.localDate} &middot; {row.data.startTime}-{row.data.endTime} &middot; {tt('counted')}: <strong>{minutesLabel(row.data.paidMinutes)}</strong> &middot; {tt(row.state)}</p>
    <p>{tt('break')}: {row.data.breakStatus==='not-reported'?t('workflow.breakReport.notReported'):row.data.breakStatus==='not-taken'?t('breaks.notTaken'):row.data.breakTreatment==='paid'?t('workflow.breakReport.paidChoice'):`${t('workflow.breakReport.unpaidChoice')} · ${minutesLabel(row.data.breakMinutes)}`}</p>{row.data.comment&&<p>{row.data.comment}</p>}
    <NfcTapDetails data={row.data}/>
    <button type="button" className="button button--outline" disabled={busy} onClick={()=>void readHistory(row.id)}>{tt('history')}</button>
    {internal?.staffShiftCancel===true&&row.state==='recorded'&&
     <StaffShiftCancel key={row.id+':'+row.revision} id={row.id} revision={row.revision} worksiteId={row.worksiteId} disabled={busy}
       onCancel={async body=>{
        if(pending.current)throw Error('uncertain');
        const controller=new AbortController();pending.current=controller;setCancelNotice(false);
        try{
         await confirmedShiftCancellation(value=>timecardCall(organizationId,'staff-cancel',value,AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])),body);
         setHistory(undefined);setSnapshot(undefined);setCloseTarget(undefined);setCancelNotice(true);setRevision(n=>n+1);
        }finally{if(pending.current===controller)pending.current=null;}
       }}/>}
    {history?.id===row.id&&<section className="notice-box"><h3>{tt('history')}</h3>{history.revisions.map(h=><div key={h.revision}><p>{tt('version')} {h.revision}: {h.data.localDate} {h.data.startTime}-{h.data.endTime} &middot; {h.reason==='created'?tt('created'):h.reason}</p><NfcTapDetails data={h.data}/></div>)}<button type="button" className="button button--outline" onClick={()=>setHistory(undefined)}>{tt('close')}</button></section>}
  </article>}
  const filterControls=<>
      <div className="agency-hours__filters">
        <label className="field-label">{c.site}<select value={site} disabled={busy} onChange={e=>{setSite(e.target.value);updateFilters()}}><option value="">{c.selectSite}</option>{[...sites].sort((a,b)=>a[1].localeCompare(b[1],i18n.language)).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
        <label className="field-label">{t('workflow.timekeeping.period')}<select value={period.kind} disabled={busy} onChange={e=>{setPeriod({...period,kind:e.target.value as AgencyPeriodKind});updateFilters()}}>
         <option value="month">{t('exports.periodMonth')}</option><option value="year">{t('workflow.timekeeping.year')}</option><option value="date">{t('exports.periodDate')}</option><option value="date-range">{t('exports.periodRange')}</option><option value="all">{t('workflow.timekeeping.allPeriods')}</option>
        </select></label>
        {source==='internal'&&period.kind==='month'&&<label className="field-label">{t('exports.periodMonth')}<input type="month" value={period.month} disabled={busy} onChange={e=>{setPeriod({...period,month:e.target.value});updateFilters()}}/></label>}
        {period.kind==='year'&&<label className="field-label">{t('workflow.timekeeping.year')}<input type="number" min="2000" max="2100" value={period.year} disabled={busy} onChange={e=>{setPeriod({...period,year:e.target.value});updateFilters()}}/></label>}
        {period.kind==='date'&&<label className="field-label">{t('exports.periodDate')}<input type="date" value={period.date} disabled={busy} onChange={e=>{setPeriod({...period,date:e.target.value});updateFilters()}}/></label>}
        {period.kind==='date-range'&&<>
         <label className="field-label">{tt('from')}<input type="date" value={period.from} disabled={busy} onChange={e=>{setPeriod({...period,from:e.target.value});updateFilters()}}/></label>
         <label className="field-label">{tt('to')}<input type="date" value={period.to} disabled={busy} onChange={e=>{setPeriod({...period,to:e.target.value});updateFilters()}}/></label>
        </>}
        {source==='internal'&&<>
         <label className="field-label">{t('workflow.timekeeping.search')}<input type="search" value={search} disabled={busy} onChange={e=>{setSearch(e.target.value);updateFilters()}}/></label>
         <label className="field-label">{tt('workerRef')}<select value={worker} disabled={busy||!workers.length} onChange={e=>{updateFilters();setWorker(e.target.value)}}><option value="">{c.selectWorker}</option>{workers.map(group=><option value={group.id} key={group.id}>{group.name}</option>)}</select></label>
        </>}
        {source==='factory'&&<label className="field-label">{tt('workerRef')}<select value={worker} disabled={busy||!factoryWorkers.length}
         onChange={e=>{updateFilters();setWorker(e.target.value)}}><option value="">{c.selectWorker}</option>{factoryWorkers.map(id=><option key={id} value={id}>{label(id)}</option>)}</select></label>}
      </div>
      {source==='internal'&&<fieldset className="agency-hours__weekday" disabled={busy}>
       <legend>{c.weekdays}</legend>
       <div className="form-actions">
        <button className="button button--outline" type="button" disabled={days.length===weekdays.length} onClick={()=>{setDays(weekdays);updateFilters()}}>{c.allDays}</button>
        <button className="button button--outline" type="button" disabled={!days.length} onClick={()=>{setDays([]);updateFilters()}}>{c.noDays}</button>
       </div>
       <div className="agency-hours__days">
        {weekdays.map(day=><label key={day}><input type="checkbox" checked={days.includes(day)} onChange={()=>{setDays(old=>old.includes(day)?old.filter(d=>d!==day):[...old,day]);updateFilters()}}/>{dayName.format(new Date(Date.UTC(2024,0,7+day,12)))}</label>)}
       </div>
      </fieldset>}
      <button type="button" className="button button--outline" disabled={busy} onClick={()=>{setSite('');setPeriod(source==='factory'?{...agencyPeriodToday(),month:period.month}:agencyPeriodToday());setSearch('');setDays(weekdays);updateFilters()}}>{t('workflow.timekeeping.reset')}</button>
      {!periodValid&&<p role="alert">{c.invalidRange}</p>}
  </>;
  const factoryAttentionPanel=<section className="notice-box" aria-labelledby={deliveriesId+'-attention'}>
        <h2 id={deliveriesId+'-attention'}>{factoryAttention[0]}</h2>
        {!waitingForForeman&&!pendingAtFactory&&!pendingAgencyReceipts&&<p>{factoryAttention[5]}</p>}
        {waitingForForeman>0&&<p>{factoryAttention[1]}: <strong>{waitingForForeman}</strong></p>}
        {pendingAtFactory>0&&<p>{factoryAttention[2]}: <strong>{pendingAtFactory}</strong></p>}
        {pendingAgencyReceipts>0&&<p>{factoryAttention[3]}: <strong>{pendingAgencyReceipts}</strong></p>}
        {checkBeforePayroll>0&&<p>{factoryAttention[4]}: <strong>{checkBeforePayroll}</strong></p>}
      </section>;
  const documentHistory=<>
      {!filteredDocuments.length&&<p>{documents.length?c.emptyMatch:source==='internal'?tt('noArchive'):c.emptyReceived}</p>}
      <div className="agency-hours__rows">{filteredDocuments.map(record=><article className="notice-box timecards-row" key={record.id}>
        <strong>{record.factoryName&&record.factoryName+' · '}{record.name}</strong>
        {source==='factory'&&<span className="monthly-record-tag monthly-record-tag--ready">{factoryCopy.checked}</span>}
        {!!(record.needsReconciliation||record.reconcileRows?.length)&&<span className="monthly-record-tag monthly-record-tag--check">{receiptReconcileWords(i18n.language)[6]}</span>}
        {record.agencyApproval&&<span className={'monthly-record-tag monthly-record-tag--'+(record.agencyApproval==='approved'?'ready':'check')}>{record.agencyApproval==='approved'?approvalWords.approved:record.agencyApproval==='returned'?returnWords[3]:approvalWords.pending}</span>}
        <p>{record.dateFrom} – {record.dateTo} · {tt('counted')}: <strong>{minutesLabel(record.paidMinutes)}</strong></p>
        <div className="form-actions">
         <button type="button" className="button button--outline" disabled={busy} onClick={()=>void act(record.id)}>{record.agencyApproval==='pending'?factoryAttention[6]:c.openTimecard}</button>
         <button type="button" className="button button--outline" disabled={busy} onClick={()=>void exportExcel(record)}><FileSpreadsheet size={17} aria-hidden="true"/>{c.exportDocument}</button>
        </div>
      </article>)}</div>
  </>;
  return <section className="agency-hours__source worker-enrollment timecards" aria-busy={busy||status==='checking'}>
    {!data?<><p role="status">{tt(status)}</p>{status==='login'&&<Link to="/login">{t('common.login')}</Link>}{reviewPanel}</>:<>
      {source==='factory'&&<section className="dashboard-panel agency-hours__monthly" aria-labelledby={deliveriesId+'-month'}>
       <div className="agency-hours__heading">
        <h2 id={deliveriesId+'-month'}>{monthTitle}</h2>
        <label className="field-label">{t('exports.periodMonth')}<input type="month" value={period.month} disabled={busy}
         onChange={e=>{if(/^20\d\d-(0[1-9]|1[0-2])$/.test(e.target.value)){setPeriod({...period,kind:'month',month:e.target.value});updateFilters()}}}/></label>
       </div>
       <p>{monthHint}</p>
       {factory?.agencySiteSheetsEnabled===true&&<AgencySiteSheetsHistory organizationId={organizationId} month={period.month}
        sites={Array.from(new Map([...(factory.sites??[]).map(s=>[s.id,{id:s.id,name:s.name}] as const),
         ...(monthlyFactoryReport?.rows??[]).flatMap(r=>r.worksiteId&&r.worksiteName?[[r.worksiteId,{id:r.worksiteId,name:r.worksiteName}] as const]:[])]).values())}
        revision={siteSheetRevision} onOpen={openSavedSite} busy={busy||monthlyRateSaving} onSaving={setMonthlyRateSaving} onSaved={()=>setSiteSheetRevision(n=>n+1)}/>}
       {!monthBounds?<p role="alert">{c.invalidRange}</p>:!monthlyFactoryReport?<p>{emptyMonth}</p>:<>
        <p>{tt('counted')}: <strong>{minutesLabel(monthlyFactoryReport.paidMinutes)}</strong> · {factoryCopy.checked}: <strong>{monthlyFactoryReport.checkedCount}</strong> · {factoryCopy.pending}: <strong>{monthlyFactoryReport.rows.length-monthlyFactoryReport.checkedCount}</strong></p>
        {!!monthlyFactoryReport.provisionalRows.length&&<p>{factoryCopy.provisionalTitle}: <strong>{monthlyFactoryReport.provisionalRows.length}</strong>. {factoryCopy.provisionalHint}</p>}
       </>}
       <div className="form-actions">
        <button type="button" className="button button--primary" disabled={busy||!monthlyFactoryReport} onClick={()=>{if(monthlyFactoryReport){openPreview(monthlyFactoryReport);setExcelError(false)}}}><ClipboardList size={17} aria-hidden="true"/>{openMonth}</button>
        <button type="button" className="button button--outline" disabled={busy||!monthlyFactoryReport?.rows.length} onClick={()=>{if(monthlyFactoryReport?.rows.length)void exportExcel(monthlyFactoryReport)}}><FileSpreadsheet size={17} aria-hidden="true"/>{exporting?c.exporting:c.exportDocument}</button>
        {pendingMonthDocuments.length>0&&<button type="button" className="button button--outline" disabled={busy} onClick={showDeliveries}>{checkDeliveries} ({pendingMonthDocuments.length})</button>}
       </div>
       {monthlyActions('card')}
       {excelError&&<p role="alert">{c.exportError}</p>}
      </section>}
      {source==='internal'&&filterControls}
      {source==='internal'&&<section className="dashboard-panel agency-hour-exports" aria-label={c.excelGroup}>
       <h2>{c.excelGroup}</h2>
       {source==='internal'&&<>
        <div className="form-actions">
         <button type="button" className="button button--primary" disabled={busy||!report} onClick={()=>{if(report){openPreview(report);setExcelError(false)}}}><ClipboardList size={17} aria-hidden="true"/>{c.timesheetPreview}</button>
         <button type="button" className="button button--outline" disabled={busy||ratesLoading||!report} onClick={()=>{if(report)void exportExcel(report)}}><FileSpreadsheet size={17} aria-hidden="true"/>{exporting||ratesLoading?c.exporting:c.exportVisible}</button>
        </div>
        {canReadWages&&wageEstimates?.size? <p className="muted-copy">{payrollWorkspaceCopy(i18n.resolvedLanguage??'en').privateExport}</p>:null}
        {canReadWages&&payUnavailable&&<p role="status">{wageCopy.unavailable}</p>}
        <p>{report?c.liveNotice:c.exportUnavailable}</p>
        {productionSites.length>0&&<section className="notice-box agency-hour-production-export" aria-label={c.productionExcel}>
         <h3>{c.productionExcel}</h3><p>{c.productionExcelHint}</p>
         <div className="form-actions hosted-timecard-date">
          <label className="field-label">{c.site}<select value={exportProduction?.id??''} disabled={busy} onChange={e=>{setExportSite(e.target.value);setSiteExportError('')}}>
           <option value="" disabled>{c.chooseProductionExcel}</option>
           {[...productionSites].sort((a,b)=>a.name.localeCompare(b.name,i18n.language)).map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
          </select></label>
          <button type="button" className="button button--outline" disabled={busy||ratesLoading||!bounds||!exportProduction} onClick={()=>void downloadProduction()}>
           <FileSpreadsheet size={17} aria-hidden="true"/>{siteExporting||ratesLoading?c.exporting:c.downloadProductionExcel}
          </button>
         </div>
         {canReadWages&&!!paySettings?.length&&<p className="muted-copy">{payrollWorkspaceCopy(i18n.resolvedLanguage??'en').possiblePrivateExport}</p>}
         {!bounds&&<p>{c.productionExcelPeriod}</p>}
         {siteExportError&&<p role="alert">{siteExportError==='empty'?c.productionExcelEmpty:c.productionExcelError}</p>}
        </section>}
        {!archiveSite&&workers.length>0&&<p>{c.siteRequired}</p>}
        {site&&!archiveScope&&internal?.shifts.some(s=>s.worksiteId===site&&s.state==='recorded')&&<p>{c.archiveFilters}</p>}
        {!snapshot&&saveButton}
        {payslipsEnabled&&<p className="muted-copy">{tt('saveTimecardHint')}</p>}

       </>}
       <p className="muted-copy">{c.shareNotice}</p>
       {excelError&&<p role="alert">{c.exportError}</p>}
      </section>}
      {cancelNotice&&<p role="status">{staffCancelCopy(i18n.resolvedLanguage).saved}</p>}
      {reviewPanel}
      {source==='internal'&&<>
        <div className="agency-hours__heading"><h2>{t('workflow.timekeeping.workers')}</h2><strong>{tt('counted')}: {minutesLabel(matchingWorkers.reduce((sum,row)=>sum+row.paidMinutes,0))}</strong></div>
        {!matchingWorkers.length&&<p>{c.emptyMatch}</p>}
        <ul className="agency-hours__workers">
          {matchingWorkers.map(group=><li key={group.id} className="notice-box"><strong>{group.name}</strong>
           <span>{c.shiftCount}: {group.rows.length}</span><span>{tt('counted')}: <strong>{minutesLabel(group.paidMinutes)}</strong></span>
           <button type="button" className="button button--outline" disabled={busy} onClick={()=>{setDetail(group.id);setHistory(undefined)}}>{tt('open')}</button>
          </li>)}
        </ul>
        {detailGroup&&workerReport&&<TimecardReportDrawer key={detailGroup.id} title={label(detailGroup.id,false)} snapshot={workerReport}
          lockedWorker={detailGroup.id} pay={pay} shiftMarks={shiftMarks}
          reportAction={report&&payslipsEnabled?<button type="button" className="button button--outline" disabled={busy}
           onClick={()=>{setDetail(undefined);setHistory(undefined);openPreview(report)}}>{tt('openFullTimecard')}</button>:null}
          estimates={wageEstimates} exportWaiting={ratesLoading} actionBusy={busy} onClose={()=>{setDetail(undefined);setHistory(undefined)}}
          extra={<details><summary>{tt('history')}</summary>
           <div className="agency-hours__rows">{detailGroup.rows.map(shiftRow)}</div>
           {notice&&<p role="alert">{tt(notice)}</p>}
          </details>}/>}

      </>}
      {source==='factory'&&<section id={deliveriesId} className="dashboard-panel agency-hours__deliveries">
       <h2><button type="button" className="button button--outline" aria-expanded={deliveriesOpen} aria-controls={deliveriesId+'-content'}
         onClick={()=>setDeliveriesOpen(open=>!open)}>{deliveriesTitle}</button></h2>
       <div id={deliveriesId+'-content'} hidden={!deliveriesOpen}>{deliveriesOpen&&<>
        <p>{deliveriesHint}</p>
        {filterControls}
        {factoryAttentionPanel}
        {periodValid&&!page&&!receiptError&&<p role="status">{tt('checking')}</p>}
        {receiptError&&<><p role="alert">{receiptPageWords[2]}</p><button type="button" className="button button--outline" disabled={busy} onClick={()=>setReceiptRevision(n=>n+1)}>{tt('refresh')}</button></>}
        {page&&<>
         {documentHistory}
         {(cursorPath.length>1||page.next)&&<nav className="form-actions" aria-label={deliveriesTitle}>
          <button type="button" className="button button--outline" disabled={busy||cursorPath.length<=1}
           onClick={()=>setReceiptNav({key:receiptFiltersKey,cursors:cursorPath.slice(0,-1)})}>{receiptPageWords[0]}</button>
          <button type="button" className="button button--outline" disabled={busy||!page.next}
           onClick={()=>{if(page.next)setReceiptNav({key:receiptFiltersKey,cursors:[...cursorPath,page.next]})}}>{receiptPageWords[1]}</button>
         </nav>}
        </>}
       </>}</div>
      </section>}
      {source==='internal'&&<>
       <div className="agency-hours__heading"><h2>{c.archive}</h2></div>
       {internal?.archivePageEnabled===false?<p role="status">{archiveWords[2]}</p>:periodValid&&!archive.page&&!archive.error&&<p role="status">{tt('checking')}</p>}
       {archive.error&&<><p role="alert">{archiveWords[2]}</p><button type="button" className="button button--outline" disabled={busy} onClick={archive.refresh}>{tt('refresh')}</button></>}
       {archive.page&&<>{documentHistory}
        {(archive.hasPrevious||archive.page.next)&&<nav className="form-actions" aria-label={c.archive}>
         <button type="button" className="button button--outline" disabled={busy||!archive.hasPrevious} onClick={archive.previous}>{archiveWords[0]}</button>
         <button type="button" className="button button--outline" disabled={busy||!archive.page.next} onClick={archive.next}>{archiveWords[1]}</button>
        </nav>}
       </>}
      </>}
      {snapshot&&<TimecardReportDrawer key={savedSite?.id??snapshotId??snapshot.source+snapshot.worksiteId+snapshot.dateFrom+snapshot.dateTo} snapshot={snapshot} title={savedSite?.worksiteName} issuedArchiveAmounts={archivedAmounts} shiftMarks={snapshot.source==='internal-live'?shiftMarks:undefined} estimates={snapshot.source==='internal-live'?wageEstimates:undefined} exportWaiting={(snapshot.source==='internal-live'||sharedFactoryWage)&&ratesLoading||!!(snapshot.source==='internal-agency'&&snapshotId&&archiveScopeId&&(issuedArchive?.archive!==snapshot||issuedArchive?.id!==snapshotId||issuedArchive?.member!==archiveScopeId))} actionBusy={busy||monthlyRateSaving} onClose={()=>{if(!monthlyRateSaving){setSnapshot(undefined);setSavedSite(undefined)}}}
        receiptWage={receiptWage}
        pay={snapshot.source==='internal-live'||sharedFactoryWage?pay:undefined}
        filterProductions={snapshot.source==='factory-monthly'&&!savedSite}
        renderProductionActions={snapshot.source==='factory-monthly'&&!savedSite&&factory?.agencySiteSheetsEnabled===true?scope=>{
         if(scope.siteIds.length!==1)return <ChooseOneSiteToSave/>;
         if(scope.workersNarrowed&&(!scope.workerIds.length||scope.workerIds.length>200))return null;
         const siteId=scope.siteIds[0],memberKey=[...scope.workerIds].sort().join(',');
         return <SaveAgencySiteSheet key={siteId+':'+period.month+':'+scope.workersNarrowed+':'+memberKey} organizationId={organizationId}
          scope={{worksiteId:siteId,month:period.month,selection:scope.workersNarrowed?{type:'selected',workerIds:[...scope.workerIds]}:{type:'all'}}}
          workerIds={scope.workerIds} showRates={payslipsEnabled} busy={busy} onBusyChange={setMonthlyRateSaving} onSaved={id=>void savedSiteLoaded(id)}/>;
        }:undefined}
        reportAction={snapshot.source==='internal-live'?saveButton??(payslipsEnabled?<small>{tt('saveTimecardScope')}</small>:null):
         snapshot.source==='connected-factory'&&openReceipt?.agencyApproval==='pending'?<section className="timecards-row">
          <p>{approvalWords.hint}</p>
          {openReceipt.reconcileRows?.length?<AgencyReceiptReconciliation key={openReceipt.id} rows={snapshot.rows.filter(r=>openReceipt.reconcileRows?.includes(r.id))}
           language={i18n.language} label={label} busy={busy} saveLabel={approvalWords.confirm} submit={actual=>void approveReceipt(openReceipt.id,actual)}/>:
           <button type="button" className="button button--primary" disabled={busy} onClick={()=>void approveReceipt(openReceipt.id)}>{approvalWords.confirm}</button>}
          {approvalError&&<p role="alert">{approvalWords.error}</p>}
          {Array.isArray(factory?.returnedReceipts)&&(returnReason===undefined?<button type="button" className="button button--outline" disabled={busy} onClick={()=>{setReturnReason('');setReturnError(false)}}>{returnWords[0]}</button>:
           <form className="auth-form" onSubmit={e=>{e.preventDefault();void returnReceipt(openReceipt.id,returnReason)}}>
            <label className="field-label">{returnWords[1]}<textarea value={returnReason} onChange={e=>setReturnReason(e.target.value)} required minLength={2} maxLength={500} disabled={busy}/></label>
            <small>{returnWords[6]}</small>{returnError&&<p role="alert">{returnWords[4]}</p>}
            <div className="form-actions"><button type="submit" className="button button--outline" disabled={busy||returnReason.trim().length<2}>{returnWords[0]}</button>
            <button type="button" className="button button--outline" disabled={busy} onClick={()=>setReturnReason(undefined)}>{t('common.cancel')}</button></div>
           </form>)}
         </section>:snapshot.source==='connected-factory'&&openReceipt?.agencyApproval==='returned'?<div className="notice-box"><strong>{returnWords[3]}</strong>{openReceipt.returnReason&&<p>{returnWords[5]}: {openReceipt.returnReason}</p>}</div>:snapshot.source==='factory-monthly'?(savedSite?payslipsEnabled?<SavedAgencySiteActions sheet={savedSite} workerIds={[...new Set(savedSite.snapshot.rows.map(r=>r.membershipId))]} busy={busy} onSavingChange={setMonthlyRateSaving}/>:null:monthlyActions('drawer',snapshot)):payslipsEnabled&&openReceipt&&snapshot.source==='connected-factory'?receivedPayrollScopes({id:openReceipt.id,snapshot,agencyApproval:openReceipt.agencyApproval??null,reconcileRows:openReceipt.reconcileRows??[]},organizationId).map(scope=><section className="timecards-row" key={scope.month}>
          <Link className="button button--primary" to={'/workspace/'+organizationId+'/payslips?'+new URLSearchParams({factoryMonth:scope.month,receipt:scope.id})}
           aria-disabled={busy||monthlyRateSaving} onClick={e=>{if(busy||monthlyRateSaving)e.preventDefault()}}>{tt('preparePayslips')} · {scope.month}</Link>
         </section>):payslipsEnabled&&snapshotId&&snapshot.source!=='connected-factory'?<Link className="button button--outline" to={payslipLink(snapshotId)}>{tt('preparePayslips')}</Link>:null}/>}
        {closeTarget&&<AgencyBookDrawer centered title={tt('saveTimecard')} closeLabel={tt('close')} busy={busy}
          onClose={()=>{setCloseTarget(undefined);setNotice('')}}>
          <p><strong>{c.site}:</strong> {closeTarget.name}</p>
          <p><strong>{t('workflow.timekeeping.period')}:</strong> <time dateTime={closeTarget.dateFrom}>{closeTarget.dateFrom}</time> &ndash; <time dateTime={closeTarget.dateTo}>{closeTarget.dateTo}</time></p>
          <p>{tt('closePeriodHint')}</p>
          {notice&&<p role="alert">{tt(notice)}</p>}
          <div className="form-actions">
            <button type="button" className="button button--outline" disabled={busy} onClick={()=>{setCloseTarget(undefined);setNotice('')}}>{t('common.cancel')}</button>
            <button type="button" className="button button--primary" disabled={busy||notice==='uncertain'} onClick={()=>void act(null)}>{tt(busy?'closingPeriod':'saveTimecard')}</button>
          </div>
        </AgencyBookDrawer>}
    </>}
    {returnedNotice&&<p className="notice-box" role="status">{returnWords[2]}</p>}
    {notice&&!closeTarget&&<p role={notice==='closedNotice'?'status':'alert'}>{tt(notice)}</p>}
    <button type="button" className="button button--outline" disabled={busy||status==='checking'} onClick={()=>{setNotice('');setSnapshot(undefined);setHistory(undefined);setRevision(n=>n+1)}}>{tt('refresh')}</button>
  </section>;
}
