import type {ShiftDayMark} from './shift-day-marks';
import {payrollWorkspaceCopy} from './payroll-workspace-copy';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {MonthlyTimecardTable} from './MonthlyTimecardTable';
import {timecardWorkerGroups,type TimecardReport,type ReportRow} from './timecard-document';
import {agencyTimecardsCopy} from './agency-timecards-copy';
import {factoryMonthlyCopy} from './factory-monthly-copy';
import {FactoryProvisionalRows} from './FactoryProvisionalRows';
import {workerLabelText} from './member-label';
import {timecardWorkbookCopy} from './timecard-workbook-copy';
import type {PayEstimates} from './agency-pay-estimate';
import type {PayEstimateSetting} from './pay-estimate-settings';
import {WorkerPayEstimateSettings} from './WorkerPayEstimateSettings';

const loadWorkbook=()=>import('./timecard-xlsx');
const workbookReloadCopy={
 pl:['Nie udało się wczytać eksportu Excel. Odśwież stronę, potem otwórz ewidencję ponownie.','Odśwież stronę'],
 ru:['Не удалось загрузить экспорт Excel. Обновите страницу, затем откройте табель снова.','Обновить страницу'],
 uk:['Не вдалося завантажити експорт Excel. Оновіть сторінку, потім знову відкрийте табель.','Оновити сторінку'],
 en:['The Excel export could not load. Refresh the page, then reopen the timecard.','Refresh page'],
};

export function TimecardReportDrawer({snapshot,sent=false,onClose,csv,title,lockedWorker,extra,actionBusy=false,estimates,exportWaiting=false,pay,reportAction,shiftMarks,filters,renderRowActions,renderProvisionalActions,scopeManaged=false}:{shiftMarks?:ReadonlyMap<string,ShiftDayMark>;snapshot:TimecardReport;sent?:boolean;onClose:()=>void;csv?:{url:string;filename:string};title?:string;lockedWorker?:string;extra?:ReactNode;actionBusy?:boolean;estimates?:PayEstimates;exportWaiting?:boolean;pay?:{settings?:PayEstimateSetting[];unavailable:boolean;onSaved:(setting:PayEstimateSetting)=>void};reportAction?:ReactNode;filters?:ReactNode;renderRowActions?:(row:ReportRow)=>ReactNode;renderProvisionalActions?:(id:string)=>ReactNode;scopeManaged?:boolean}){
  const {t,i18n}=useTranslation(),tt=(k:string)=>t('timecards.'+k),m=(k:string)=>t('monthlyTimesheets.'+k);
  const saving=useRef(false);
  const workbook=useRef<ReturnType<typeof loadWorkbook>|undefined>(undefined);
  const [busy,setBusy]=useState(false),[failure,setFailure]=useState<'load'|'generate'>(),[selectedWorker,setWorker]=useState('');
  const [editing,setEditing]=useState<{workerId:string;name:string;month:string}>();
  const [paySaving,setPaySaving]=useState(false);
  const worker=lockedWorker??selectedWorker;
  const locale=i18n.resolvedLanguage||'pl';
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
  const workerOptions=timecardWorkerGroups(snapshot.rows,t('memberNames.historicalMissing'),t('memberNames.reference'),locale);
  if(snapshot.source==='internal-live'){
   const existing=new Set(workerOptions.map(w=>w.id));
   for(const a of snapshot.absences??[])if(!existing.has(a.membershipId)){existing.add(a.membershipId);workerOptions.push({id:a.membershipId,name:a.name,rows:[],totals:{shiftCount:0,paidMinutes:0,grossMinutes:0,breakMinutes:0}})}
  }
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
      await downloadAgencyTimecardWorkbook(snapshot,timecardWorkbookCopy(t,locale,sent),worker||undefined,undefined,estimates);
    }catch{setFailure('generate')}finally{saving.current=false;setBusy(false)}
  }
  return <AgencyBookDrawer centered title={title??(snapshot.source==='factory-monthly'?factoryMonthlyCopy(locale).title:preview?c.timesheetPreview:m('title'))} closeLabel={tt('close')} busy={busy||actionBusy||paySaving||!!editing} onClose={onClose}>
    {filters}
    <div className="monthly-toolbar hosted-monthly-timecard__export">
     {!scopeManaged&&!lockedWorker&&(!factoryMonthly||workerOptions.length>0)&&<label className="field-label">{c.exportScope}<select value={worker} disabled={busy} onChange={e=>{setWorker(e.target.value);if(failure==='generate')setFailure(undefined)}}>
      <option value="">{preview?c.selectWorker:c.fullDocument}</option>{workerOptions.map(({id,name})=><option key={id} value={id}>{name}{(labelCounts.get(name)??0)>1?' · '+id.slice(0,8):''}</option>)}
     </select></label>}
     <button type="button" className="button button--primary" disabled={busy||actionBusy||exportWaiting||failure==='load'||!canExport} onClick={()=>void download()}>{busy||exportWaiting?c.exporting:c.download}</button>
     {reportAction}
     {csv&&!worker&&<a className="button button--outline" href={csv.url} download={csv.filename}>{tt('download')}</a>}
    </div>
    {estimates?.size? <p className="muted-copy">{payrollWorkspaceCopy(locale).privateExport}</p>:null}
    {preview&&<p className="muted-copy">{c.liveNotice}</p>}
    {worker&&<p className="muted-copy">{preview?c.liveExtract:c.extractNotice}</p>}
    {failure==='generate'&&<p role="alert">{c.exportError}</p>}
    {failure==='load'&&<div><p role="alert">{reloadExplanation}</p><button type="button" className="button button--outline" onClick={()=>window.location.reload()}>{reloadLabel}</button></div>}
    {pay?.unavailable&&<p role="status">{tt('workerPayUnavailable')}</p>}
    {preview&&pay&&<p className="muted-copy">{tt('workerPayHint')}</p>}
    {provisional.length>0&&<FactoryProvisionalRows rows={provisional} renderActions={renderProvisionalActions}/>}
    {!canExport&&<p role="status">{factoryCopy.noFinished}</p>}
    {(!factoryMonthly||canExport)&&<MonthlyTimecardTable key={worker} snapshot={snapshot} shiftMarks={shiftMarks} sent={sent} membershipId={worker||undefined} estimates={estimates} workerPay={preview&&!!pay}
      scopeManaged={scopeManaged} renderRowActions={renderRowActions} onEditPay={preview&&pay&&!pay.unavailable&&pay.settings?(workerId,name,month)=>setEditing({workerId,name,month}):undefined} actionBusy={busy||actionBusy||paySaving}/>}
    {extra}
    {editing&&pay?.settings&&<AgencyBookDrawer centered title={editing.name} closeLabel={tt('close')} busy={paySaving} onClose={()=>setEditing(undefined)}>
     <WorkerPayEstimateSettings key={editing.workerId+':'+editing.month} organizationId={snapshot.organizationId} workerId={editing.workerId}
      initialMonth={editing.month} initialSettings={pay.settings} onSaving={setPaySaving}
      onSaved={setting=>{pay.onSaved(setting);setEditing(undefined)}}/>
    </AgencyBookDrawer>}
  </AgencyBookDrawer>;
}
