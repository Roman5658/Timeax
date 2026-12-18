import {ReceivedWagePreviewPanel} from './ReceivedWagePreviewPanel';
import {receiptWagePreview,type ReceiptWageInput} from './received-wage-preview';
import {timesheetSenderLabel,timesheetSenderName} from './timesheet-sender.ts';
import type {ShiftDayMark} from './shift-day-marks';
import {payrollWorkspaceCopy} from './payroll-workspace-copy';
import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {MonthlyTimecardTable} from './MonthlyTimecardTable';
import {timecardWorkerGroups,type TimecardReport,type ReportRow} from './timecard-document';
import {agencyTimecardsCopy} from './agency-timecards-copy';
import {factoryMonthlyCopy} from './factory-monthly-copy';
import {FactoryProvisionalRows} from './FactoryProvisionalRows';
import {workerLabelText} from './member-label';
import {timecardWorkbookCopy} from './timecard-workbook-copy';
import type {IssuedArchiveAmounts} from './issued-archive-amounts';
import {agencyPayEstimates,type PayEstimates} from './agency-pay-estimate';
import type {PayEstimateSetting} from './pay-estimate-settings';
import {WorkerPayEstimateSettings} from './WorkerPayEstimateSettings';
import {factoryReportProductions,projectFactoryProductions,type FactoryProductionReadScope} from './factory-report-production-filter';
import './factory-report-production-filter.css';
export type {FactoryProductionReadScope} from './factory-report-production-filter';

const loadWorkbook=()=>import('./timecard-xlsx');
const productionCopy={
 pl:{label:'Produkcje w ewidencji',all:'Wszystkie produkcje',selected:'Wybrane produkcje',clear:'Wyczyść wybór',readOnly:'Filtr obejmuje ewidencję i plik Excel. Pełne rozliczenie jest dostępne bez filtra produkcji.'},
 en:{label:'Productions in the timesheet',all:'All productions',selected:'Selected productions',clear:'Clear selection',readOnly:'The filter applies to the timecard and Excel. Full payroll is available without the production filter.'},
 ru:{label:'Производства в табеле',all:'Все производства',selected:'Выбранные производства',clear:'Снять выбор',readOnly:'Фильтр применяется к табелю и Excel. Общий расчёт доступен без фильтра по производству.'},
 uk:{label:'Виробництва в табелі',all:'Усі виробництва',selected:'Вибрані виробництва',clear:'Зняти вибір',readOnly:'Фільтр застосовується до табеля й Excel. Загальний розрахунок доступний без фільтра за виробництвом.'},
} as const;
const workersCopy={
 pl:{label:'Pracownicy w ewidencji',all:'Wszyscy pracownicy',selected:'Wybrani pracownicy',clear:'Wyczyść wybór',readOnly:'Filtr pracowników obejmuje ewidencję i plik Excel. Pełne rozliczenie jest dostępne bez filtrów.'},
 en:{label:'Workers in the timesheet',all:'All workers',selected:'Selected workers',clear:'Clear selection',readOnly:'The worker filter applies to the timecard and Excel. Full payroll is available without filters.'},
 ru:{label:'Работники в табеле',all:'Все работники',selected:'Выбранные работники',clear:'Снять выбор',readOnly:'Фильтр работников применяется к табелю и Excel. Полный расчёт доступен без фильтров.'},
 uk:{label:'Працівники в табелі',all:'Усі працівники',selected:'Вибрані працівники',clear:'Зняти вибір',readOnly:'Фільтр працівників застосовується до табеля й Excel. Повний розрахунок доступний без фільтрів.'},
} as const;
const workbookReloadCopy={
 pl:['Nie udało się wczytać eksportu Excel. Odśwież stronę, potem otwórz ewidencję ponownie.','Odśwież stronę'],
 ru:['Не удалось загрузить экспорт Excel. Обновите страницу, затем откройте табель снова.','Обновить страницу'],
 uk:['Не вдалося завантажити експорт Excel. Оновіть сторінку, потім знову відкрийте табель.','Оновити сторінку'],
 en:['The Excel export could not load. Refresh the page, then reopen the timecard.','Refresh page'],
};

export function TimecardReportDrawer({snapshot:baseSnapshot,sent=false,onClose,csv,title,lockedWorker,extra,actionBusy=false,estimates,exportWaiting=false,pay,reportAction,shiftMarks,filters,renderRowActions,renderProvisionalActions,scopeManaged=false,filterProductions=false,renderProductionActions,issuedArchiveAmounts,receiptWage}:{receiptWage?:{inputs:ReadonlyMap<string,ReceiptWageInput>;change:(id:string,value:ReceiptWageInput)=>void;sharedRate?:true};shiftMarks?:ReadonlyMap<string,ShiftDayMark>;snapshot:TimecardReport;sent?:boolean;onClose:()=>void;csv?:{url:string;filename:string};title?:string;lockedWorker?:string;extra?:ReactNode;actionBusy?:boolean;estimates?:PayEstimates;exportWaiting?:boolean;pay?:{settings?:PayEstimateSetting[];unavailable:boolean;onSaved:(setting:PayEstimateSetting)=>void};reportAction?:ReactNode;filters?:ReactNode;renderRowActions?:(row:ReportRow)=>ReactNode;renderProvisionalActions?:(id:string)=>ReactNode;scopeManaged?:boolean;filterProductions?:boolean;renderProductionActions?:(scope:FactoryProductionReadScope)=>ReactNode;issuedArchiveAmounts?:IssuedArchiveAmounts}){
  const {t,i18n}=useTranslation(),tt=(k:string)=>t('timecards.'+k),m=(k:string)=>t('monthlyTimesheets.'+k);
  const saving=useRef(false);
  const workbook=useRef<ReturnType<typeof loadWorkbook>|undefined>(undefined);
  const [busy,setBusy]=useState(false),[failure,setFailure]=useState<'load'|'generate'>(),[selectedWorker,setWorker]=useState('');
  const [editing,setEditing]=useState<{workerId:string;name:string;month:string}>();
  const [paySaving,setPaySaving]=useState(false),[productionIds,setProductionIds]=useState<string[]|null>(null);
  const [workerIds,setWorkerIds]=useState<string[]|null>(null);
  const legacyWorker=lockedWorker??selectedWorker;
  const locale=i18n.resolvedLanguage||'pl';
  const production=productionCopy[locale.split('-')[0] as keyof typeof productionCopy]??productionCopy.pl;
  const productionSource=filterProductions&&!scopeManaged&&!sent&&baseSnapshot.source==='factory-monthly'?baseSnapshot:undefined;
  const productionOptions=useMemo(()=>productionSource?factoryReportProductions(productionSource,locale):[],[productionSource,locale]);
  const people=workersCopy[locale.split('-')[0] as keyof typeof workersCopy]??workersCopy.pl;
  const workerMulti=!!productionSource&&!lockedWorker;
  const worker=workerMulti?'':legacyWorker;
  const workerSelection=workerMulti?workerIds:worker||null;
  const productionNarrowed=!!productionSource&&productionIds!==null;
  const workerNarrowed=workerMulti&&workerIds!==null;
  const narrowed=useMemo(()=>productionSource&&(productionNarrowed||workerNarrowed)?projectFactoryProductions(productionSource,productionIds,workerSelection,locale,production.selected):undefined,[productionSource,productionIds,workerSelection,productionNarrowed,workerNarrowed,locale,production.selected]);
  const snapshot=narrowed?.report??baseSnapshot;
  const filtersDisabled=busy||actionBusy||exportWaiting||paySaving||!!editing;
  const productionActions=productionNarrowed&&narrowed?.report.rows.length&&renderProductionActions?renderProductionActions(narrowed):null;
  const c=agencyTimecardsCopy(locale),preview=snapshot.source==='internal-live',factoryMonthly=snapshot.source==='factory-monthly';
  const factoryCopy=factoryMonthlyCopy(locale),canExport=!factoryMonthly||snapshot.rows.some(row=>!worker||row.membershipId===worker);
  const provisional=factoryMonthly?snapshot.provisionalRows.filter(row=>!worker||row.membershipId===worker).map(row=>({
    id:row.id,date:row.data.localDate,start:row.data.startTime,end:row.data.endTime,worksite:row.worksiteName,
    entryTiming:row.data.entryTiming,presencePending:row.presencePending,worker:workerLabelText(row.workerLabel,t('memberNames.historicalMissing'),t('memberNames.reference'))
  })):[];
  const [reloadExplanation,reloadLabel]=workbookReloadCopy[locale.split('-')[0] as keyof typeof workbookReloadCopy]??workbookReloadCopy.en;
  useEffect(()=>{
   // Fetch the version-matched module when the report opens, not on initial app load or first export click.
   if(actionBusy||exportWaiting||!canExport)return;
   workbook.current??=loadWorkbook();
   void workbook.current.catch(()=>{});
  },[actionBusy,exportWaiting,canExport]);
  const workerOptions=timecardWorkerGroups(workerMulti&&productionSource?[...productionSource.rows,...productionSource.provisionalRows]:baseSnapshot.rows,t('memberNames.historicalMissing'),t('memberNames.reference'),locale);
  if(baseSnapshot.source==='internal-live'||(workerMulti&&baseSnapshot.source==='factory-monthly')){
   const existing=new Set(workerOptions.map(w=>w.id));
   for(const a of baseSnapshot.absences??[])if(!existing.has(a.membershipId)){existing.add(a.membershipId);workerOptions.push({id:a.membershipId,name:a.name,rows:[],totals:{shiftCount:0,paidMinutes:0,grossMinutes:0,breakMinutes:0}})}
  }
  const shownEstimates=estimates??(pay?.settings&&!sent?agencyPayEstimates(snapshot,pay.settings):undefined);
  const receiptPreview=receiptWage&&!sent?receiptWagePreview(snapshot,receiptWage.inputs):undefined;
  const labelCounts=new Map<string,number>();
  for(const {name} of workerOptions)labelCounts.set(name,(labelCounts.get(name)??0)+1);
  async function download(){
    if(saving.current||actionBusy||exportWaiting||failure==='load'||!canExport)return;
    saving.current=true;setBusy(true);setFailure(undefined);
    try{
      workbook.current??=loadWorkbook();
      const exporter=await workbook.current.catch(()=>undefined);
      if(!exporter){setFailure('load');return}
      const {downloadAgencyTimecardWorkbook}=exporter;
      await downloadAgencyTimecardWorkbook(snapshot,timecardWorkbookCopy(t,locale,sent),worker||undefined,undefined,shownEstimates,!sent&&!scopeManaged?issuedArchiveAmounts:undefined,receiptPreview);
    }catch{setFailure('generate')}finally{saving.current=false;setBusy(false)}
  }
  return <AgencyBookDrawer centered title={title??(snapshot.source==='factory-monthly'?factoryMonthlyCopy(locale).title:preview?c.timesheetPreview:m('title'))} closeLabel={tt('close')} busy={busy||actionBusy||paySaving||!!editing} onClose={onClose}>
    {snapshot.source==='connected-factory'&&timesheetSenderName(snapshot.senderName)&&<p>{timesheetSenderLabel(locale)}: <strong>{snapshot.senderName}</strong></p>}
    {filters}
    {productionOptions.length>0&&<details className="notice-box factory-report-production-filter">
     <summary>{production.label}: {productionNarrowed?production.selected+' '+(narrowed?.siteIds.length??0):production.all}</summary>
     <div className="form-actions">
      <button type="button" className="button button--outline button--small" disabled={filtersDisabled||!productionNarrowed} onClick={()=>{setProductionIds(null);if(failure==='generate')setFailure(undefined)}}>{production.all}</button>
      <button type="button" className="button button--outline button--small" disabled={filtersDisabled||(productionNarrowed&&narrowed?.siteIds.length===0)} onClick={()=>{setProductionIds([]);if(failure==='generate')setFailure(undefined)}}>{production.clear}</button>
     </div>
     <fieldset disabled={filtersDisabled}><legend className="sr-only">{production.label}</legend>
      {productionOptions.map(site=><label key={site.id} className="timecards-check"><input type="checkbox" checked={productionNarrowed&&(narrowed?.siteIds.includes(site.id)??false)} onChange={event=>{
       const checked=event.target.checked;
       setProductionIds(previous=>checked?[...(previous??[]),site.id]:(previous??[]).filter(id=>id!==site.id));
       if(failure==='generate')setFailure(undefined);
      }}/>{site.name}{productionOptions.filter(o=>o.name===site.name).length>1?' · '+site.id.slice(0,8):''}</label>)}
     </fieldset>
    </details>}
    {workerMulti&&workerOptions.length>0&&<details className="notice-box factory-report-production-filter">
     <summary>{people.label}: {workerNarrowed?people.selected+' '+workerOptions.filter(({id})=>workerIds.includes(id)).length:people.all}</summary>
     <div className="form-actions">
      <button type="button" className="button button--outline button--small" disabled={filtersDisabled||!workerNarrowed} onClick={()=>{setWorkerIds(null);if(failure==='generate')setFailure(undefined)}}>{people.all}</button>
      <button type="button" className="button button--outline button--small" disabled={filtersDisabled||workerIds?.length===0} onClick={()=>{setWorkerIds([]);if(failure==='generate')setFailure(undefined)}}>{people.clear}</button>
     </div>
     <fieldset disabled={filtersDisabled}><legend className="sr-only">{people.label}</legend>
      {workerOptions.map(({id,name})=><label key={id} className="timecards-check"><input type="checkbox" checked={workerIds?.includes(id)??false} onChange={event=>{
       const checked=event.target.checked;
       setWorkerIds(previous=>checked?[...new Set([...(previous??[]),id])]:(previous??[]).filter(workerId=>workerId!==id));
       if(failure==='generate')setFailure(undefined);
      }}/>{name}{(labelCounts.get(name)??0)>1?' · '+id.slice(0,8):''}</label>)}
     </fieldset>
    </details>}
    <div className="monthly-toolbar hosted-monthly-timecard__export">
     {!workerMulti&&!scopeManaged&&!lockedWorker&&(!factoryMonthly||workerOptions.length>0)&&<label className="field-label">{c.exportScope}<select value={worker} disabled={filtersDisabled} onChange={e=>{setWorker(e.target.value);if(failure==='generate')setFailure(undefined)}}>
      <option value="">{preview?c.selectWorker:c.fullDocument}</option>{workerOptions.map(({id,name})=><option key={id} value={id}>{name}{(labelCounts.get(name)??0)>1?' · '+id.slice(0,8):''}</option>)}
     </select></label>}
     <button type="button" className="button button--primary" disabled={busy||actionBusy||exportWaiting||failure==='load'||!canExport} onClick={()=>void download()}>{busy||exportWaiting?c.exporting:c.download}</button>
     {narrowed?productionActions:reportAction}
     {csv&&!worker&&!narrowed&&<a className="button button--outline" href={csv.url} download={csv.filename}>{tt('download')}</a>}
    </div>
    {receiptWage&&!sent&&snapshot.source==='connected-factory'&&<ReceivedWagePreviewPanel
     workers={workerOptions.filter(p=>!worker||p.id===worker)} inputs={receiptWage.inputs} locale={locale} busy={busy||actionBusy}
     change={receiptWage.change} sharedRate={receiptWage.sharedRate}/>}
    {narrowed&&!productionActions&&reportAction&&<p className="muted-copy">{productionNarrowed?production.readOnly:people.readOnly}</p>}
    {shownEstimates?.size? <p className="muted-copy">{payrollWorkspaceCopy(locale).privateExport}</p>:null}
    {preview&&<p className="muted-copy">{c.liveNotice}</p>}
    {worker&&<p className="muted-copy">{preview?c.liveExtract:c.extractNotice}</p>}
    {failure==='generate'&&<p role="alert">{c.exportError}</p>}
    {failure==='load'&&<div><p role="alert">{reloadExplanation}</p><button type="button" className="button button--outline" onClick={()=>window.location.reload()}>{reloadLabel}</button></div>}
    {pay?.unavailable&&<p role="status">{tt('workerPayUnavailable')}</p>}
    {preview&&pay&&<p className="muted-copy">{tt('workerPayHint')}</p>}
    {provisional.length>0&&<FactoryProvisionalRows rows={provisional} renderActions={renderProvisionalActions}/>}
    {!canExport&&<p role="status">{factoryCopy.noFinished}</p>}
    {(!factoryMonthly||canExport)&&<MonthlyTimecardTable key={worker} snapshot={snapshot} receiptPreview={receiptPreview} shiftMarks={productionNarrowed?undefined:shiftMarks} sent={sent} membershipId={worker||undefined} estimates={shownEstimates} issuedArchiveAmounts={!sent&&!scopeManaged?issuedArchiveAmounts:undefined} workerPay={!sent&&!!pay}
      scopeManaged={scopeManaged} renderRowActions={renderRowActions} onEditPay={!sent&&pay&&!pay.unavailable&&pay.settings?(workerId,_name,month)=>setEditing({workerId,name:workerLabelText(snapshot.rows.filter(row=>row.membershipId===workerId&&row.workerLabel?.name).at(-1)?.workerLabel,t('memberNames.historicalMissing')),month}):undefined} actionBusy={busy||actionBusy||paySaving}/>}
    {!narrowed&&extra}
    {editing&&pay?.settings&&<AgencyBookDrawer centered title={editing.name} closeLabel={tt('close')} busy={paySaving} onClose={()=>setEditing(undefined)}>
     <WorkerPayEstimateSettings key={editing.workerId+':'+editing.month} organizationId={snapshot.organizationId} workerId={editing.workerId}
      initialMonth={editing.month} initialSettings={pay.settings} onSaving={setPaySaving}
      onSaved={setting=>{pay.onSaved(setting);setEditing(undefined)}}/>
    </AgencyBookDrawer>}
  </AgencyBookDrawer>;
}
