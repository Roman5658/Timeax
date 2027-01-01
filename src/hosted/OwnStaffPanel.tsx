import {confirmedShiftCancellation,staffCancelCopy,StaffShiftCancel} from './StaffShiftCancel';
import {useWorkspaceBootPending} from "./HostedLoading";
import {timesheetSenderLabel,timesheetSenderName} from './timesheet-sender.ts';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useTranslation} from 'react-i18next';
import {useSearchParams} from 'react-router-dom';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {minutesLabel} from './timecards';
import {NfcTapDetails} from './NfcTapDetails';
import {warsawTeamDay} from './team-communication';
import {ownMonth,ownStaffRequest,parseOwnContext,parseOwnDelivery,parseOwnPage,parseOwnPayslip,parseOwnPreview,parseOwnSheet,
 type OwnContext,type OwnDelivery,type OwnHistoryKind,type OwnPage,type OwnPayslip,type OwnPreview,type OwnRole,type OwnSheet,type OwnShift} from './own-staff';
import {StationaryCardSettings} from './StationaryCardSettings';
import {OwnNfcOverdue} from './OwnNfcOverdue';

import {ownStaffCopy} from './own-staff-copy';
import {readWithRetry} from './retry-read';
import {useAutoRetryWake} from './auto-retry';
import {useLeaderTeamAdmin} from './LeaderTeamPanel';
import {MonthlyTimecardTable} from './MonthlyTimecardTable';
import {ownFactoryTimecard} from './own-staff-timecard';
import {timecardWorkbookCopy} from './timecard-workbook-copy';
import {agencyTimecardsCopy} from './agency-timecards-copy';
import {PayslipDatedRateFields} from './PayslipDatedRateFields';
import {shiftRateDay} from './draft-rate-period-editor';
import type {DraftRateRange} from './draft-rate-overrides';
import '../styles/agency-hours.css';

const amount=(raw:string)=>{const s=raw.trim().replace(',','.'); if(!/^\d{1,6}(\.\d{1,2})?$/.test(s))return;const [a,b='']=s.split('.');return Number(a)*100+Number(b.padEnd(2,'0'))};
const shiftDay=(month:string)=>warsawTeamDay().startsWith(month)?warsawTeamDay():month+'-01';
type Mode='hours'|'sheets'|'pays'|'nfc';
type Edit={row?:OwnShift;workerId:string;worksiteId:string;localDate:string;startTime:string;endTime:string;breakStatus:'not-reported'|'not-taken'|'taken';breakMinutes:number;breakTreatment:'paid'|'unpaid';comment:string;reason:string};
type PayEdit={sheet:OwnSheet;workerId:string;rate:string;ranges:DraftRateRange[];deductions:{name:string;cents:string}[];revision:number};
type Props={organizationId:string;membershipId:string;role:OwnRole;initialMode?:Mode};

export function OwnStaffPanel({organizationId:org,membershipId:member,role,initialMode}:Props){
 const {t,i18n}=useTranslation(),lang=i18n.resolvedLanguage??'pl',c=ownStaffCopy(lang);
 const money=new Intl.NumberFormat(lang,{style:'currency',currency:'PLN'});
 const admin=role==='factory_admin',foreman=role==='team_leader',worker=role==='worker';
 const [searchParams]=useSearchParams();
 const anchorMonth=/^20\d{2}-(0[1-9]|1[0-2])$/.test(searchParams.get('month')??'')?searchParams.get('month')!:undefined;
 const [month,Month]=useState(()=>anchorMonth??warsawTeamDay().slice(0,7)),[mode,Mode]=useState<Mode>(initialMode??'hours'),[revision,R]=useState(0);
 useEffect(()=>{if(anchorMonth)Month(anchorMonth)},[anchorMonth]);
 const [scope,C]=useState<OwnContext>(),[status,S]=useState<'loading'|'ready'|'unavailable'>('loading');
 useWorkspaceBootPending(status==='loading');
 const [busy,B]=useState(false),[notice,N]=useState<{error:boolean;text:string}>();
 const [filter,F]=useState(''),[site,X]=useState(''),[edit,E]=useState<Edit>(),[preview,P]=useState<OwnPreview>();
 const [sheet,H]=useState<OwnSheet>(),[delivery,D]=useState<OwnDelivery>(),[returnReason,Y]=useState<string>(),[pay,Q]=useState<PayEdit>(),[slip,J]=useState<OwnPayslip>(),[issueConfirm,I]=useState(false);
 const [pages,A]=useState<{kind:OwnHistoryKind;before:{createdAt:string;id:string}[];data?:OwnPage}>(),[rowPage,Z]=useState(0);
 const [workerDetail,showWorker]=useState<string>(),[detailPage,setDetailPage]=useState(0);
 const factoryHours=admin&&mode==='hours';
 const locked=useRef(false),attempt=useRef<{signature:string;id:string}|undefined>(undefined);
 const foremen=useLeaderTeamAdmin(org,member,admin&&mode==='hours'&&!!scope?.deliveries.length,revision);
 const sender=(id:string)=>{const person=foremen.value?.names.find(n=>n.membershipId===id);return person?[person.firstName,person.lastName].join(' '):''};
 const wk=(id:string)=>scope?.workers.find(x=>x.id===id)?.name??c.name;
 const place=(id:string)=>scope?.sites.find(x=>x.id===id)?.name??c.site;
 useEffect(()=>{
  const abort=new AbortController();S('loading');
  void readWithRetry(signal=>ownStaffRequest(org,'context',{month},signal),abort.signal,3).then(result=>{
   const value=parseOwnContext(result,org,member,role,month);
   if(!value)throw Error('unavailable');
   if(!abort.signal.aborted){C(value);S('ready');X(x=>value.sites.some(s=>s.id===x)?x:(foreman?value.sites.find(s=>value.workers.some(w=>w.worksiteIds.includes(s.id)))?.id:undefined)??value.sites[0]?.id??'');F(x=>!x||value.workers.some(w=>w.id===x)?x:'');}
  }).catch(()=>{if(!abort.signal.aborted){C(undefined);S('unavailable');}});
  return()=>abort.abort();
 },[org,member,role,month,revision]);
 useAutoRetryWake(status==='unavailable',revision,()=>R(n=>n+1));
 function clearPeriod(next:string){
  if(!ownMonth(next))return;
  Month(next);F('');P(undefined);H(undefined);D(undefined);A(undefined);Q(undefined);J(undefined);Z(0);showWorker(undefined);setDetailPage(0);N(undefined);
 }
 function op(action:string,body:object){const signature=JSON.stringify([org,member,action,body]);if(attempt.current?.signature!==signature)attempt.current={signature,id:crypto.randomUUID()};return {...body,operationId:attempt.current.id}}
 async function run(fn:()=>Promise<void>){
  if(locked.current)return;locked.current=true;B(true);N(undefined);
  try{await fn();attempt.current=undefined;}catch(e){N({error:true,text:e instanceof Error&&['conflict','period-closed','missing-delivery','active-nfc','active-shift','unresolved','entry-mode'].includes(e.message)?c.changed:c.unavailable});}
  finally{B(false);locked.current=false;}
 }
 const saved=()=>{N({error:false,text:c.saved});R(r=>r+1)};
 const factoryNfc=scope?.factoryOwnNfc===true;
 const canRecordAt=(siteId:string)=>!worker||scope?.sites.some(s=>s.id===siteId&&s.nfc!==true)===true;
 const workerCanRecord=scope?.workers.find(w=>w.id===member)?.worksiteIds.some(canRecordAt)===true;
 const nfcOnly={en:'Record at the NFC tag on site.',pl:'Zapisz zmianę przy znaczniku NFC w zakładzie.',ru:'Запишите смену у метки NFC на площадке.',uk:'Запишіть зміну біля NFC-мітки на майданчику.'}[lang.split('-')[0]];

 const eligibleWorkers=foreman&&mode==='sheets'?scope?.workers.filter(w=>w.worksiteIds.includes(site)):scope?.workers;
 const filters=filter?{workerIds:[filter]}:{};
 function openShift(row?:OwnShift){
  const first=scope?.workers.find(w=>w.id===filter)??scope?.workers[0];
  const workerId=row?.membershipId??(worker?member:first?.id??'');
  E({row,workerId,worksiteId:row?.worksiteId??first?.worksiteIds.find(canRecordAt)??'',
   localDate:row?.data.localDate??shiftDay(month),startTime:row?.data.startTime??'06:00',endTime:row?.data.endTime??'14:00',
   breakStatus:row?.data.breakStatus??'not-taken',breakMinutes:row?.data.breakMinutes??0,breakTreatment:row?.data.breakTreatment??'unpaid',comment:row?.data.comment??'',reason:''});
 }
 function record(e:FormEvent){
  e.preventDefault();if(!edit||busy||!edit.worksiteId||!canRecordAt(edit.worksiteId)||edit.startTime===edit.endTime||edit.localDate.slice(0,7)!==month)return;
  void run(async()=>{
   const action=edit.row?'correct':'record',body={worksiteId:edit.worksiteId,localDate:edit.localDate,startTime:edit.startTime,endTime:edit.endTime,
    breakStatus:edit.breakStatus,breakMinutes:edit.breakMinutes,breakTreatment:edit.breakTreatment,comment:edit.comment,
    ...(!worker?{workerId:edit.workerId}:{}),...(edit.row?{id:edit.row.id,revision:edit.row.revision,reason:edit.reason}: {})};
   await ownStaffRequest(org,action,op(action,body));E(undefined);saved();
  });
 }
 function requestPreview(){
  const body={month,...filters,...(foreman?{worksiteId:site}:{})};
  void run(async()=>{const v=parseOwnPreview(await ownStaffRequest(org,foreman?'delivery-preview':'sheet-preview',body),org,month);if(!v)throw Error();P(v)});
 }
 function commitSheet(){
  if(!preview)return;
  void run(async()=>{
   const action=foreman?'send-sheet':'save-sheet',body={month,...filters,...(foreman?{worksiteId:site}:{}),expectedDigest:preview.digest};
   const v=await ownStaffRequest(org,action,op(action,body));
   if(foreman){if(!parseOwnDelivery(v,org,month))throw Error();N({error:false,text:c.sent});R(r=>r+1);}
   else{const h=parseOwnSheet(v,org,month);if(!h)throw Error();H(h);saved();}
   P(undefined);
  });
 }
 function openPay(who:string,source:OwnSheet,draft?:OwnPayslip){
  Q({sheet:source,workerId:who,rate:draft?(draft.rateCents/100).toFixed(2):'',ranges:draft?.rateOverrides?.map(r=>({from:r.from,to:r.to,rate:(r.rateCents/100).toFixed(2)}))??[],deductions:draft?.deductions.map(d=>({name:d.name,cents:(d.cents/100).toFixed(2)}))??[],revision:draft?.revision??0});
 }
 const payWindow=pay&&scope?.datedRatesEnabled===true?ownFactoryTimecard(pay.sheet,scope,'archived',agencyTimecardsCopy(lang).selectSite):undefined;
 const rateWindow=payWindow?{from:payWindow.dateFrom,to:payWindow.dateTo}:undefined;
 const rateRanges=pay&&rateWindow?[...pay.ranges].sort((a,b)=>a.from.localeCompare(b.from)).map(x=>({from:x.from,to:x.to,rateCents:amount(x.rate)??0})):[];
 const ratesValid=rateRanges.length<=31&&rateRanges.every((x,i)=>rateWindow&&shiftRateDay(x.from,0)===x.from&&shiftRateDay(x.to,0)===x.to&&x.from>=rateWindow.from&&x.to<=rateWindow.to&&x.from<=x.to&&x.rateCents>0&&x.rateCents<=1000000&&(!i||rateRanges[i-1].to<x.from));
 function editPayDraft(draft:OwnPayslip){
  if(!admin||draft.state!=='draft'||draft.month!==month)return;
  void run(async()=>{const h=parseOwnSheet(await ownStaffRequest(org,'sheet-read/'+draft.sheetId),org,draft.month);if(!h?.workerIds.includes(draft.workerId))throw Error();J(undefined);openPay(draft.workerId,h,draft)});
 }
 function savePay(e:FormEvent){
  e.preventDefault();if(!pay)return;
  const rateCents=amount(pay.rate),deductions=pay.deductions.map(item=>({name:item.name.trim(),cents:amount(item.cents)}));
  if(!rateCents||!ratesValid||deductions.some(d=>!d.name||d.cents===undefined)){N({error:true,text:c.changed});return;}
  void run(async()=>{
   const action='save-payslip',body={month,workerId:pay.workerId,sheetId:pay.sheet.id,rateCents,deductions,revision:pay.revision,...(rateWindow?{rateOverrides:rateRanges}:{})};
   const slip=parseOwnPayslip(await ownStaffRequest(org,action,op(action,body)),org,month,pay.workerId);if(!slip||slip.state!=='draft')throw Error();
   Q(undefined);J(slip);I(false);saved();
  });
 }
 function issue(){
  if(!slip||!admin)return;
  void run(async()=>{
   const action='issue-payslip',body={id:slip.id,revision:slip.revision,confirmed:true};
   const result=parseOwnPayslip(await ownStaffRequest(org,action,op(action,body)),org,slip.month,slip.workerId);
   if(!result||result.state!=='issued')throw Error();J(result);I(false);saved();
  });
 }
 function decide(returned:boolean){
  if(!delivery||!admin)return;
  void run(async()=>{
   const action=returned?'return-delivery':'approve-delivery',body={id:delivery.id,revision:delivery.revision,...(returned?{reason:returnReason?.trim()}:{})};
   const result=parseOwnDelivery(await ownStaffRequest(org,action,op(action,body)),org,delivery.month);if(!result)throw Error();
   Y(undefined);D(result);saved();
  });
 }
 function page(kind:OwnHistoryKind,before:{createdAt:string;id:string}[]=[]){
  void run(async()=>{
   const cursor=before.at(-1),v=parseOwnPage(await ownStaffRequest(org,'history',{kind,month,...(cursor?{before:cursor}:{})}),org,kind);
   if(!v)throw Error();A({kind,before,data:v});
  });
 }
 function exact(kind:OwnHistoryKind,id:string,date=month){
  void run(async()=>{
   if(kind==='payslips'){const p=parseOwnPayslip(await ownStaffRequest(org,'payslip-read/'+id),org,date,worker?member:undefined);if(!p)throw Error();J(p);I(false);}
   else if(kind==='timesheets'){const h=parseOwnSheet(await ownStaffRequest(org,'sheet-read/'+id),org,date);if(!h)throw Error();H(h);}
   else{const d=parseOwnDelivery(await ownStaffRequest(org,'delivery-read/'+id),org,date);if(!d)throw Error();D(d);Y(undefined);}
  });
 }
 const rows=scope?.shifts.filter(r=>!filter||r.membershipId===filter)??[];
 const ownRoster=factoryHours?(scope?.workers??[]).filter(w=>!filter||w.id===filter):[];
 const ownRowsByWorker=new Map<string,OwnShift[]>();
 if(factoryHours)for(const row of rows){const group=ownRowsByWorker.get(row.membershipId);if(group)group.push(row);else ownRowsByWorker.set(row.membershipId,[row]);}
 const detailRows=workerDetail?ownRowsByWorker.get(workerDetail)??[]:[];
 const approvedMinutes=(shifts:OwnShift[])=>shifts.reduce((sum,row)=>sum+(row.status==='approved'?row.data.paidMinutes:0),0);
 const monthlyWords=agencyTimecardsCopy(lang);
 const headingForHours=t('nav.timekeeping');
 function pickWorker(value:string){F(value);Z(0);P(undefined);showWorker(undefined);setDetailPage(0);}
 const workersField=<label className="field-label">{c.name}<select value={filter} disabled={busy} onChange={e=>pickWorker(e.target.value)}><option value="">{c.all}</option>{eligibleWorkers?.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label>;
 const monthField=<label className="field-label">{c.month}<input type="month" value={month} disabled={busy} onChange={e=>clearPeriod(e.target.value)}/></label>;
 const recordButton=<button type="button" className="button button--primary" disabled={busy||!scope?.sites.length||!scope?.workers.length||worker&&!workerCanRecord} onClick={()=>openShift()}>{c.record}</button>;
 const pager=(pageNumber:number,total:number,setPage:(n:number)=>void)=>
  total>10?<nav className="form-actions"><button type="button" className="button button--outline" disabled={busy||pageNumber===0} onClick={()=>setPage(pageNumber-1)}>{c.last}</button><button type="button" className="button button--outline" disabled={busy||(pageNumber+1)*10>=total} onClick={()=>setPage(pageNumber+1)}>{c.next}</button></nav>:null;
 const rowTable=(rows:OwnShift[],actions=false)=>rows.length?<div className="monthly-worker-table-wrap">
  <table className="monthly-worker-table"><thead><tr>{[c.name,c.site,c.date,c.shift,c.paid,c.status,...(actions?['']:[])].map((x,i)=><th key={i} scope="col">{x}</th>)}</tr></thead><tbody>
  {rows.map(r=><tr key={r.id}><th scope="row">{wk(r.membershipId)}</th><td>{place(r.worksiteId)}</td><td>{r.data.localDate}</td><td>{r.data.startTime}–{r.data.endTime}</td><td>{minutesLabel(r.data.paidMinutes)}<NfcTapDetails data={r.data}/></td><td>{c[r.status]}</td>{actions&&<td>{(admin||foreman||worker&&r.source==='manual'&&r.status==='pending'&&canRecordAt(r.worksiteId))&&r.status!=='cancelled'&&<button type="button" className="button button--outline button--small" disabled={busy} onClick={()=>openShift(r)}>{t('timecards.edit')}</button>}
   {!worker&&scope?.staffShiftCancel===true&&r.status!=='cancelled'&&<StaffShiftCancel key={r.id+':'+r.revision}
    id={r.id} worksiteId={r.worksiteId} revision={r.revision} disabled={busy}
    onCancel={async body=>{
     if(locked.current)throw Error('uncertain');
     locked.current=true;B(true);N(undefined);
     try{
      await confirmedShiftCancellation(value=>ownStaffRequest(org,'cancel',{id:value.id,revision:value.revision,operationId:value.operationId,reason:value.reason},AbortSignal.timeout(12000)),body,true);
      E(undefined);P(undefined);N({error:false,text:staffCancelCopy(lang).saved});R(n=>n+1);
     }finally{locked.current=false;B(false);}
    }}/>}</td>}</tr>)}
  </tbody></table>
 </div>:<p>{c.empty}</p>;
 const ownReport=(data:OwnPreview,status:'preview'|'archived')=>scope&&ownFactoryTimecard(data,scope,status,agencyTimecardsCopy(lang).selectSite);
 const reportView=(data:OwnPreview,status:'preview'|'archived')=>{
  const report=ownReport(data,status);
  if(!admin||!report)return rowTable(data.rows);
  const x=agencyTimecardsCopy(lang);
  return <><MonthlyTimecardTable key={data.digest+status} snapshot={report} scopeManaged/><div className='form-actions'>
   <button type='button' className='button button--outline' disabled={busy} onClick={()=>void run(async()=>{
    const {downloadAgencyTimecardWorkbook}=await import('./timecard-xlsx');
    await downloadAgencyTimecardWorkbook(report,{...timecardWorkbookCopy(t,lang),factorySource:c.title});
   })}>{x.exportDocument}</button></div></>;
 };
 const tab=(v:Mode,label:string)=><button type="button" className="button button--outline" aria-pressed={mode===v} onClick={()=>{Mode(v);pickWorker('');A(undefined);N(undefined)}} disabled={busy}>{label}</button>;
 return <section className="workflow-stack" aria-busy={busy}>
  <p>{c.scope}</p>
  {!initialMode&&<div className="form-actions" aria-label={c.title}>{tab('hours',c.hours)}{foreman&&tab('sheets',c.sheets)}{!foreman&&tab('pays',c.pays)}{admin&&factoryNfc&&tab('nfc',c.nfc)}</div>}
  {status!=='ready'?<p role="status">{status==='loading'?t('timecards.checking'):c.unavailable} <button type="button" className="button button--outline" disabled={status==='loading'} onClick={()=>R(r=>r+1)}>{t('timecards.refresh')}</button></p>:<>
   {mode!=='nfc'&&!factoryHours&&<div className="form-actions">{monthField}
    {!worker&&mode!=='pays'&&workersField}
    {foreman&&mode==='sheets'&&<label className="field-label">{c.site}<select value={site} disabled={busy} onChange={e=>{X(e.target.value);pickWorker('')}}>{scope?.sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
   </div>}
   {factoryHours&&<div className="agency-hours">
    <section className="dashboard-panel agency-hours__monthly" aria-label={c.sheets}>
     <div className="agency-hours__heading"><h2>{c.sheets}</h2></div>
     <div className="agency-hours__filters">{monthField}{workersField}</div>
     <p>{c.approved}: <strong>{minutesLabel(approvedMinutes(rows))}</strong> · {c.pending}: <strong>{rows.filter(row=>row.status==='pending').length}</strong></p>
     <div className="form-actions">
      <button type="button" className="button button--primary" disabled={busy||!scope?.workers.length} onClick={requestPreview}>{c.preview}</button>
      <button type="button" className="button button--outline" disabled={busy} onClick={()=>page('timesheets')}>{c.history}: {c.sheets}</button>
     </div>
    </section>
    <section className="dashboard-panel agency-hours__monthly" aria-label={headingForHours}>
     <div className="agency-hours__heading"><h2>{t('workflow.timekeeping.workers')}</h2>{recordButton}</div>
     {!ownRoster.length&&<p>{monthlyWords.emptyMatch}</p>}
     <ul className="agency-hours__workers">{ownRoster.slice(rowPage*10,rowPage*10+10).map(w=>{
      const shifts=ownRowsByWorker.get(w.id)??[];
      return <li className="notice-box" key={w.id}><strong>{w.name}</strong><span>{monthlyWords.shiftCount}: {shifts.filter(row=>row.status!=='cancelled').length}</span>
       <span>{c.approved}: <strong>{minutesLabel(approvedMinutes(shifts))}</strong></span>
       <button type="button" className="button button--outline" aria-label={c.file+': '+w.name} disabled={busy} onClick={()=>{showWorker(w.id);setDetailPage(0)}}>{c.file}</button></li>;
     })}</ul>{pager(rowPage,ownRoster.length,Z)}
    </section>
   </div>}
   {mode==='hours'&&!factoryHours&&<section className="dashboard-panel"><h2>{c.hours}</h2>{recordButton}{worker&&scope?.sites.some(s=>s.nfc)&&!workerCanRecord&&<p>{nfcOnly}</p>}{rowTable(rows.slice(rowPage*10,rowPage*10+10),true)}
    {pager(rowPage,rows.length,Z)}</section>}
   {(foreman&&mode==='sheets'||factoryHours)&&<section className={factoryHours?'dashboard-panel agency-hours__deliveries':'dashboard-panel'}>
    {foreman&&<><h2>{c.sheets}</h2><button type="button" className="button button--primary" disabled={busy||!site||!eligibleWorkers?.length} onClick={requestPreview}>{c.preview}</button>
     {scope?.staffShiftCancel&&<details><summary>{c.hours}</summary>{rowTable(rows.filter(row=>row.worksiteId===site).slice(rowPage*10,rowPage*10+10),true)}
      {pager(rowPage,rows.filter(row=>row.worksiteId===site).length,Z)}</details>}</>}
    {factoryHours?<h2>{c.inbox}</h2>:<h3>{c.history}</h3>}
    {factoryHours&&!scope?.deliveries.length&&<p>{c.empty}</p>}{(scope?.deliveries??[]).map(d=><div className="notice-box" key={d.id}><span>{[place(d.worksiteId),sender(d.leaderId),d.month,c[d.state]].filter(Boolean).join(' · ')}</span> <button type="button" className="button button--outline" disabled={busy} onClick={()=>exact('deliveries',d.id,d.month)}>{c.file}</button></div>)}
    <div className="form-actions"><button type="button" className="button button--outline" disabled={busy} onClick={()=>page('deliveries')}>{c.history}: {c.inbox}</button></div>
   </section>}
   {mode==='pays'&&!foreman&&<section className="dashboard-panel"><h2>{c.pays}</h2>{(scope?.drafts??[]).map(p=><div className="notice-box" key={p.id}>{wk(p.workerId)} · {money.format(p.netCents/100)} <button type="button" className="button button--outline" onClick={()=>{J(p);I(false)}} disabled={busy}>{c.file}</button></div>)}<div className="form-actions">
    {admin&&<button type="button" className="button button--outline" disabled={busy} onClick={()=>page('timesheets')}>{c.sheets}</button>}
    <button type="button" className="button button--outline" disabled={busy} onClick={()=>page('payslips')}>{c.history}: {c.pays}</button>
   </div></section>}
   {mode==='nfc'&&admin&&<section className="dashboard-panel workflow-stack"><h2>{c.nfc}</h2><p>{c.nfcHelp}</p>{!factoryNfc?<p role="status">{c.nfcUnavailable}</p>:!scope?.sites.length?<p>{t('workspaceRead.empty')}</p>:<><label className="field-label">{c.site}<select value={site} onChange={e=>X(e.target.value)}>{scope?.sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    {site&&<StationaryCardSettings key={site} ownerKind="factory" organizationId={org} worksiteId={site} language={lang.split('-')[0]} showSetup onMode={()=>R(r=>r+1)}/>}
    {site&&<OwnNfcOverdue key={'overdue-'+site} org={org} site={site} language={lang.split('-')[0]} workerLabel={wk} onCleared={()=>R(r=>r+1)}/>}</>}</section>}
  </>}
  {pages?.data&&mode!=='nfc'&&<section className="notice-box"><h3>{c.history}</h3>{pages.data.items.length?<ul>{pages.data.items.map(x=><li key={x.id}>{x.month} · {minutesLabel(x.paidMinutes)}{x.workerId?' · '+wk(x.workerId):''} <button type="button" className="button button--outline button--small" disabled={busy} onClick={()=>exact(pages.kind,x.id,x.month)}>{c.file}</button></li>)}</ul>:<p>{c.empty}</p>}
   <div className="form-actions"><button type="button" className="button button--outline" disabled={busy||!pages.before.length} onClick={()=>page(pages.kind,pages.before.slice(0,-1))}>{c.last}</button>
    <button type="button" className="button button--outline" disabled={busy||!pages.data.next} onClick={()=>pages.data?.next&&page(pages.kind,[...pages.before,pages.data.next])}>{c.next}</button></div></section>}
  {notice&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}
  {preview&&<AgencyBookDrawer centered title={c.sheets} closeLabel={t('common.close')} busy={busy} onClose={()=>P(undefined)}>{reportView(preview,'preview')}<p>{c.paid}: {minutesLabel(preview.paidMinutes)} · {c.pending}: {preview.pendingCount}</p><button className="button button--primary" type="button" disabled={busy||!preview.rows.length||preview.pendingCount>0} onClick={commitSheet}>{foreman?c.send:c.saveSheet}</button>{notice&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}</AgencyBookDrawer>}
  {sheet&&<AgencyBookDrawer centered title={c.sheets+' · '+sheet.month} closeLabel={t('common.close')} busy={busy} onClose={()=>H(undefined)}>{reportView(sheet,'archived')}{admin&&sheet.workerIds.map(id=>{
   const draft=scope?.drafts.find(p=>p.workerId===id&&p.month===sheet.month);
   return <div key={id}>{wk(id)} <button type="button" className="button button--outline" disabled={busy||draft?.state==='issued'||sheet.month!==month} onClick={()=>{openPay(id,sheet,draft);H(undefined)}}>{c.saveDraft}</button></div>
  })}</AgencyBookDrawer>}
  {delivery&&<AgencyBookDrawer centered title={c.inbox+' · '+delivery.month} closeLabel={t('common.close')} busy={busy} onClose={()=>D(undefined)}><p>{[place(delivery.worksiteId),c[delivery.state]].filter(Boolean).join(' · ')}</p>{timesheetSenderName(delivery.senderName)&&<p>{timesheetSenderLabel(lang)}: {delivery.senderName}</p>}{rowTable(delivery.rows)}{delivery.reason&&<p>{delivery.reason}</p>}
   {admin&&delivery.state==='pending'&&(returnReason===undefined?<div className="form-actions"><button type="button" className="button button--primary" disabled={busy} onClick={()=>decide(false)}>{c.approve}</button><button type="button" className="button button--outline" disabled={busy} onClick={()=>Y('')}>{c.return}</button></div>:<form className="auth-form" onSubmit={e=>{e.preventDefault();if(returnReason.trim())decide(true)}}><label className="field-label">{c.reason}<textarea required maxLength={500} value={returnReason} onChange={e=>Y(e.target.value)}/></label><button className="button button--primary" disabled={busy||!returnReason.trim()}>{c.return}</button></form>)}
   {notice&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}</AgencyBookDrawer>}
  {pay&&<AgencyBookDrawer centered className="payroll-book" title={wk(pay.workerId)} closeLabel={t('common.close')} busy={busy} onClose={()=>Q(undefined)}>
   <form className="auth-form" onSubmit={savePay}><label className="field-label">{c.rate}<input inputMode="decimal" value={pay.rate} required disabled={busy} onChange={e=>Q({...pay,rate:e.target.value})}/></label>
   {rateWindow&&<PayslipDatedRateFields ranges={pay.ranges} window={rateWindow} language={lang} locked={busy} valid={ratesValid} onChange={ranges=>Q({...pay,ranges})}/>}<h3>{c.deductions}</h3>
   {pay.deductions.map((d,i)=><div className="pay-deduction" key={i}><input aria-label={c.reason} value={d.name} maxLength={80} required onChange={e=>Q({...pay,deductions:pay.deductions.map((x,j)=>i===j?{...x,name:e.target.value}:x)})}/>
    <input aria-label="PLN" inputMode="decimal" value={d.cents} required onChange={e=>Q({...pay,deductions:pay.deductions.map((x,j)=>i===j?{...x,cents:e.target.value}:x)})}/>
    <button type="button" className="button button--outline" onClick={()=>Q({...pay,deductions:pay.deductions.filter((_,j)=>i!==j)})}>{t('canonicalPayslips.remove')}</button></div>)}
   <button type="button" className="button button--outline" disabled={busy||pay.deductions.length>=20} onClick={()=>Q({...pay,deductions:[...pay.deductions,{name:'',cents:''}]})}>{c.add}</button>
   <button className="button button--primary" disabled={busy||!amount(pay.rate)||!ratesValid}>{c.save}</button>{notice&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}</form></AgencyBookDrawer>}
  {slip&&<AgencyBookDrawer centered title={c.pays+' · '+slip.month} closeLabel={t('common.close')} busy={busy} onClose={()=>J(undefined)}><p>{wk(slip.workerId)}</p><dl>
   <dt>{c.paid}</dt><dd>{minutesLabel(slip.paidMinutes)}</dd><dt>{c.gross}</dt><dd>{money.format(slip.grossCents/100)}</dd><dt>{c.deductions}</dt><dd>{money.format(slip.deductionCents/100)}</dd><dt>{c.net}</dt><dd>{money.format(slip.netCents/100)}</dd>
  </dl>{slip.rateOverrides?.map(r=><p key={r.from}>{r.from}–{r.to} · {minutesLabel(r.paidMinutes)} · {money.format(r.rateCents/100)}</p>)}{slip.deductions.map(d=><p key={d.name}>{d.name}: {money.format(d.cents/100)}</p>)}
   {admin&&slip.state==='draft'&&!issueConfirm&&<button type='button' className='button button--outline' disabled={busy||slip.month!==month} onClick={()=>editPayDraft(slip)}>{t('timecards.edit')}</button>}
   {admin&&slip.state==='draft'&&(issueConfirm?<><p>{c.issueCheck}</p><button type="button" className="button button--primary" disabled={busy} onClick={issue}>{c.issue}</button><button type="button" className="button button--outline" disabled={busy} onClick={()=>I(false)}>{t('common.cancel')}</button></>:<button type="button" className="button button--outline" disabled={busy} onClick={()=>I(true)}>{c.issue}</button>)}
   {notice&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}</AgencyBookDrawer>}
  {factoryHours&&workerDetail&&!edit&&scope?.workers.some(w=>w.id===workerDetail)&&<AgencyBookDrawer centered title={wk(workerDetail)} closeLabel={t('common.close')} busy={busy} onClose={()=>showWorker(undefined)}>
   <div className="agency-hours__heading"><strong>{c.month}: {month}</strong><span>{c.approved}: {minutesLabel(approvedMinutes(detailRows))}</span></div>
   {rowTable(detailRows.slice(detailPage*10,detailPage*10+10),true)}{pager(detailPage,detailRows.length,setDetailPage)}
  </AgencyBookDrawer>}
  {edit&&<AgencyBookDrawer centered title={c.record} closeLabel={t('common.close')} busy={busy} onClose={()=>E(undefined)}><form className="auth-form" onSubmit={record}>
   {!worker&&<label className="field-label">{c.name}<select required value={edit.workerId} disabled={!!edit.row||busy} onChange={e=>{const target=scope?.workers.find(x=>x.id===e.target.value);E({...edit,workerId:e.target.value,worksiteId:target?.worksiteIds[0]??''})}}>{scope?.workers.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label>}
   <label className="field-label">{c.site}<select required value={edit.worksiteId} disabled={!!edit.row||busy} onChange={e=>E({...edit,worksiteId:e.target.value})}>{scope?.sites.filter(s=>scope.workers.find(w=>w.id===edit.workerId)?.worksiteIds.includes(s.id)&&canRecordAt(s.id)).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   <label className="field-label">{c.date}<input required type="date" value={edit.localDate} onChange={e=>E({...edit,localDate:e.target.value})}/></label><div className="form-actions">
    <label className="field-label">{t('timecards.start')}<input type="time" required value={edit.startTime} onChange={e=>E({...edit,startTime:e.target.value})}/></label>
    <label className="field-label">{t('timecards.end')}<input type="time" required value={edit.endTime} onChange={e=>E({...edit,endTime:e.target.value})}/></label></div>
   <label className="field-label">{t('monthlyTimesheets.breaks')}<input type="number" min={0} step={1} value={edit.breakMinutes} onChange={e=>{const breakMinutes=Number(e.target.value);E({...edit,breakMinutes,breakStatus:breakMinutes>0?'taken':'not-taken'})}}/></label>
   {edit.breakMinutes>0&&<label><input type="checkbox" checked={edit.breakTreatment==='paid'} onChange={e=>E({...edit,breakTreatment:e.target.checked?'paid':'unpaid'})}/> {t('workflow.breakReport.paidChoice')}</label>}
   <label className="field-label">{t('timecards.comment')}<textarea maxLength={500} value={edit.comment} onChange={e=>E({...edit,comment:e.target.value})}/></label>
   {edit.row&&<label className="field-label">{c.reason}<input required maxLength={500} value={edit.reason} onChange={e=>E({...edit,reason:e.target.value})}/></label>}
   <button className="button button--primary" disabled={busy||!edit.worksiteId||edit.localDate.slice(0,7)!==month}>{c.save}</button>
   {notice&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}</form></AgencyBookDrawer>}
 </section>;
}
