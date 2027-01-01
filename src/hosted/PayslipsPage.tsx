import {receiptPayrollRequest,receivedPayrollWorkers} from './received-payroll-scope';
import {factoryHoursCall} from './factory-timecards';
import {parseAgencyReceiptDetail} from './factory-receipt-history';
import {useAccountants} from './accountant-access-client';
import {payslipTimecardCopy} from './payslip-timecard-copy';
import {payrollWorkspaceCopy} from './payroll-workspace-copy';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {simpleSourceGroups} from './payslips-send';
import {useMemberNames} from './MemberNames';
import {workerLabelText} from './member-label';
import {useEffect,useRef,useState} from 'react';import {Link,useLocation,useNavigate} from 'react-router-dom';import {useTranslation} from 'react-i18next';
import {RegistrationFrame} from '../components/PublicExperience';import {PrivateAccess} from './PrivateAccess';import {StagingSessionPanel} from '../modules/auth/pages/StagingSessionPanel';import {isWorkerLocal} from './worker-enrollment';import {minutesLabel} from './timecards';import {calculatePayroll} from '../modules/payroll/domain/payroll';
import {payslipsCall,parsePayslips,parsePublication,cents,type PayContext,type PayPublication,type PaySource} from './payslips';import {PayslipPdfButton} from './PayslipPdfButton';
import {PayrollRatesPanel} from './PayrollRatesPanel';
import {PayslipDraftEditor,AccountantAssignment} from './PayslipDraftEditor';
import {PayslipAmounts} from './PayslipAmounts';
import {SimplePayslipSend} from './SimplePayslipSend';
import {readWithRetry} from './retry-read';
import {useAutoRetryWake} from './auto-retry';
import {loadedWorkerPayslip} from './worker-payslip-open';
import {StaffPayslipHistory} from './StaffPayslipHistory';
import {useInboxCopy} from './InboxControls';
import {loadAgencySiteSheet} from './agency-site-sheets';
import {getSiteSheetPayrollCopy,siteSheetPayrollRequest,siteSheetPayrollWorkers,type SiteSheetPayrollWorkers} from './site-sheet-payroll-scope';
import '../styles/timecards.css';import '../styles/worker-enrollment.css';import '../styles/payslips.css';
const money=(c:number)=>(c/100).toFixed(2)+' PLN';
function Source({s}:{s:PaySource}){const {t}=useTranslation(),tx=(k:string)=>t('canonicalPayslips.'+k),[showRows,setShowRows]=useState(false);return <div className="pay-source"><strong>{s.agencyName} / {s.siteName}</strong><p>{tx(s.kind)}  /  {s.dateFrom}  -  {s.dateTo}</p><p>{tx('worker')}: {workerLabelText(s.workerLabel,t('memberNames.historicalMissing'),t('memberNames.reference'))}</p><strong>{tx('hours')}: {minutesLabel(s.paidMinutes)}</strong><details onToggle={e=>setShowRows(e.currentTarget.open)}><summary>{tx('sourceRows')}</summary>{showRows&&<>{s.rows.map(r=><p key={r.id}>{r.data.localDate}: {r.data.startTime}-{r.data.endTime}, {minutesLabel(r.data.paidMinutes)}</p>)}<p>Europe/Warsaw</p></>}</details></div>}
function Preliminary(){const {t}=useTranslation(),tx=(k:string)=>t('canonicalPayslips.'+k);const [hours,H]=useState(''),[rate,R]=useState(''),[basis,B]=useState('gross'),[add,A]=useState('0');const rateC=cents(rate),addC=cents(add),v=hours.trim()&&rateC!==undefined&&addC!==undefined?calculatePayroll({dayHours:Number(hours.replace(',','.')),nightHours:0,dayRate:rateC/100,nightRate:0,additions:addC/100,deductions:0,note:''}):undefined;
return <details className="notice-box"><summary>{tx('preliminary')}</summary><p>{tx('preliminaryHint')}</p><label className="field-label">{tx('estimatedHours')}<input inputMode="decimal" value={hours} onChange={e=>H(e.target.value)}/></label><label className="field-label">{tx('rate')}<input inputMode="decimal" value={rate} onChange={e=>R(e.target.value)}/></label><label className="field-label">{tx('basis')}<select value={basis} onChange={e=>B(e.target.value)}><option value="gross">{tx('gross')}</option><option value="net">{tx('net')}</option></select></label><label className="field-label">{tx('additions')}<input inputMode="decimal" value={add} onChange={e=>A(e.target.value)}/></label>{v&&<p role="status">{tx('estimate')}: {money(Math.round(v.gross*100))} {tx(basis)}</p>}</details>}
export function PayslipsPanel({organizationId,revision=0,showTitle=true,onPublicationOpened,accountantLink,expectedMember}:{organizationId:string;revision?:number;showTitle?:boolean;accountantLink?:string;expectedMember?:string;onPublicationOpened?:(id:string)=>void}){
 const {t,i18n}=useTranslation(),words=payrollWorkspaceCopy(i18n.resolvedLanguage??'en'),tx=(k:string)=>t('canonicalPayslips.'+k),tt=(k:string)=>t('timecards.'+k);const [c,C]=useState<PayContext>(),[status,S]=useState('checking'),[refresh,R]=useState(0),[busy,B]=useState(false),[notice,N]=useState(''),[document,D]=useState<PayPublication>();const pending=useRef(false);
 const paging=useInboxCopy(), [workerPage,W]=useState<{organizationId:string;cursors:string[]}>({organizationId,cursors:[]});
 const cursors=workerPage.organizationId===organizationId?workerPage.cursors:[], currentCursor=cursors.at(-1);
 const where=useLocation(),{hash}=where,navigate=useNavigate(),opened=useRef(new Set<string>()),deepLink=useRef('');
 function closeDocument(){
  D(undefined);
  if(hash.startsWith('#payslip-'))navigate(where.pathname+where.search,{replace:true,preventScrollReset:true,state:where.state});
 }
 useEffect(()=>{const abort=new AbortController();C(undefined);S('checking');D(undefined);void readWithRetry(signal=>payslipsCall(organizationId,currentCursor?'context?workerPublicationPage='+encodeURIComponent(currentCursor):'context',undefined,signal,accountantLink),abort.signal,3,12000).then(v=>parsePayslips(v,organizationId)).then(v=>{if(accountantLink&&(v.role!=='accountant'||v.membershipId!==expectedMember))throw Error('denied');if(!abort.signal.aborted){C(v);S('ready')}}).catch(e=>{if(!abort.signal.aborted)S(['login','denied'].includes(e.message)?e.message:'unavailable')});return()=>abort.abort()},[organizationId,revision,refresh,currentCursor,accountantLink,expectedMember]);
 useAutoRetryWake(status==='unavailable',refresh,()=>R(n=>n+1));
 const {context:names,label:memberLabel}=useMemberNames(!accountantLink&&!onPublicationOpened&&c&&c.role!=='worker'?organizationId:undefined,revision+refresh);
 const label=(id:string)=>names?.workers.some(w=>w.membershipId===id)?memberLabel(id):id.slice(0,8);
 const accountantDirectory=useAccountants(organizationId,c?.role==='agency_admin'&&c.accountants.length>0);
 const accountantName=(id:string)=>accountantDirectory.rows?.find(x=>x.memberId===id&&!x.revoked)?.name;

 function deleteDraft(id:string,revision:number){
  const draft=c?.drafts.find(d=>d.id===id&&d.revision===revision&&!d.assignee_id);
  if(!busy&&!pending.current&&c?.organizationId===organizationId&&c.role==='agency_admin'&&draft&&
    window.confirm(payslipTimecardCopy(i18n.resolvedLanguage??'en').deleteDraftConfirm))void act('delete-draft',{id,revision});
 }
 function openPublication(scope:PayContext,receipt:PayPublication){
  D(receipt);
  const key=scope.organizationId+':'+scope.membershipId+':'+receipt.id;
  if(scope.role==='worker'&&onPublicationOpened&&!opened.current.has(key)){opened.current.add(key);onPublicationOpened(receipt.id)}
 }
 async function act(action:string,body?:Record<string,unknown>){
  if(pending.current)return;
  const readId=action.startsWith('read/')?action.slice(5):undefined;
  const scope=c?.organizationId===organizationId?c:undefined;
  if(readId&&(!scope||scope.role!=='worker'&&scope.staffPublicationArchive!==true&&!scope.published.some(p=>p.id===readId)))return;
  if(readId&&scope?.role==='worker'){
   const receipt=loadedWorkerPayslip(scope,organizationId,readId);
   if(receipt){N('');openPublication(scope,receipt);return;}
   // An exact push-link may point to a document outside the currently loaded page.
  }
  pending.current=true;B(true);N('');
  try{
   const v=await payslipsCall(organizationId,action,body?{...body,operationId:crypto.randomUUID()}:undefined,undefined,accountantLink);
   if(readId){
    const receipt=parsePublication(v,organizationId);
    if(!scope||receipt.id!==readId||scope.role==='worker'&&receipt.document.source.workerKey!==scope.membershipId)throw Error('unavailable');
    openPublication(scope,receipt);
   }else{N('saved');R(n=>n+1)}
  }catch(e){N(['login','denied','conflict','invalid'].includes((e as Error).message)?(e as Error).message:'uncertain');if(!readId)R(n=>n+1)}
  finally{pending.current=false;B(false)}
 }
 useEffect(()=>{
  if(!hash){deepLink.current='';return}
  const target=hash.match(/^#payslip-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/)?.[1];
  if(!target||busy||!c||c.organizationId!==organizationId||c.role!=='worker')return;
  const key=organizationId+':'+c.membershipId+':'+target;
  if(deepLink.current===key)return;
  deepLink.current=key;void act('read/'+target);
  // Scope and the exact route/hash decide whether an authorized receipt exists.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[hash,c,organizationId,busy]);
 const requestedId=c?.role==='agency_admin'?new URLSearchParams(where.search).get('timecard'):null;
 const requestedMonth=c?.role==='agency_admin'?new URLSearchParams(where.search).get('factoryMonth'):null;
 const receiptPayroll=c?.role==='agency_admin'?receiptPayrollRequest(where.search):undefined;
 const sitePayroll=receiptPayroll!==undefined?receiptPayroll:c?.role==='agency_admin'?siteSheetPayrollRequest(where.search):undefined;
 const fromReceipt=receiptPayroll!==undefined;
 const siteId=sitePayroll?.id,siteMonth=sitePayroll?.month;
 const siteKey=siteId&&siteMonth&&c?.organizationId===organizationId?organizationId+':'+c.membershipId+':'+(fromReceipt?'receipt':'site')+':'+siteId+':'+siteMonth:undefined;
 const [scopedSite,setScopedSite]=useState<{key:string;value:SiteSheetPayrollWorkers|null}>();
 const savedPayroll=scopedSite?.key===siteKey?scopedSite?.value:undefined;
 const siteWords=getSiteSheetPayrollCopy(i18n.resolvedLanguage??'en');
 useEffect(()=>{
  if(!siteKey||!siteId||!siteMonth)return;
  const controller=new AbortController();
  setScopedSite(undefined);
  const request={id:siteId,month:siteMonth};
  void readWithRetry(async signal=>fromReceipt?
   receivedPayrollWorkers(parseAgencyReceiptDetail(await factoryHoursCall(organizationId,'read/'+siteId,undefined,signal),organizationId,siteId),organizationId,request):
   siteSheetPayrollWorkers(await loadAgencySiteSheet(organizationId,siteId,signal),organizationId,request),controller.signal,0,12000)
   .then(value=>{if(!controller.signal.aborted)setScopedSite({key:siteKey,value})})
   .catch(()=>{if(!controller.signal.aborted)setScopedSite({key:siteKey,value:null})});
  return()=>controller.abort();
 },[organizationId,siteKey,siteId,siteMonth,fromReceipt,revision,refresh]);
 const configuringBase=sitePayroll===undefined&&c?.role==='agency_admin'&&requestedId===null&&requestedMonth===null&&hash==='#base-payroll';
 const simpleDrafts=new Set(c?.role==='agency_admin'?simpleSourceGroups(c).flatMap(g=>g.targets.flatMap(x=>x.draft?[x.draft.id]:[])):[]);
 const monthlyActive=c?.sources.some(s=>s.kind==='factory'&&s.factoryMonthly===true);
 const remainingDrafts=c?.drafts.filter(d=>!simpleDrafts.has(d.id)&&(!monthlyActive||d.kind!=='factory'||d.source.factoryMonthly===true||d.assignee_id!==null))??[];
 return <section className="worker-enrollment timecards payslips" aria-busy={busy}>{showTitle&&<h2>{tx('title')}</h2>}{!c||c.organizationId!==organizationId?<p role="status">{tt(status)}</p>:<>
 {configuringBase&&c.settings&&<section className="notice-box" id="base-payroll"><h3>{words.base}</h3><Link to={where.pathname+where.search} className="button button--outline">{tx('title')}</Link><PayrollRatesPanel key={c.organizationId+':'+c.membershipId} context={c} busy={busy} label={label}/></section>}
 {!configuringBase&&<>
 {c.role==='agency_admin'&&sitePayroll!==undefined&&!savedPayroll&&(sitePayroll===null||savedPayroll===null?<>
  <p role="alert">{siteWords.missing}</p><Link className="button button--outline" to={'/workspace/'+organizationId+'/payslips'}>{tt('allPayslips')}</Link></>:<p role="status">{siteWords.loading}</p>)}
 {c.role==='agency_admin'&&(sitePayroll===undefined||savedPayroll)&&<SimplePayslipSend key={c.organizationId+':'+c.membershipId+':'+(requestedMonth??requestedId??'all')+':'+(siteKey??'')}
  requestedId={requestedId} requestedMonth={requestedMonth} siteSheet={savedPayroll??undefined} fromReceipt={fromReceipt} context={c} busy={busy} label={label} onBusy={value=>{pending.current=value;B(value)}} onContext={C} onDeleteDraft={deleteDraft} onEnable={()=>{if(c.settings&&!c.settings.enabled)void act('settings',{enabled:true,autoDraft:c.settings.auto_draft,revision:c.settings.revision})}}/>}
 {(c.role==='accountant'||c.role==='agency_admin'&&sitePayroll===undefined&&requestedId===null&&requestedMonth===null&&remainingDrafts.length>0)&&<details className="notice-box" open={c.role==='accountant'?true:undefined}><summary>{tx('drafts')} ({remainingDrafts.length})</summary>{!remainingDrafts.length&&<p>{tx('noDrafts')}</p>}{remainingDrafts.map(d=><PayslipDraftEditor key={d.id+':'+d.revision} draft={d} context={c} busy={busy} act={act} onDeleteDraft={deleteDraft} label={id=>accountantName(id)??(c.accountants.findIndex(a=>a.id===id)>=0?t('canonicalPayslips.accountantNumber',{number:c.accountants.findIndex(a=>a.id===id)+1}):label(id))}><Source s={d.source}/></PayslipDraftEditor>)}</details>}
 {c.role==='agency_admin'&&c.accountants.length>0&&c.drafts.some(d=>simpleDrafts.has(d.id))&&<details className="notice-box">
  <summary>{tx('assignee')}</summary>
  {c.drafts.filter(d=>simpleDrafts.has(d.id)).map(d=><div key={d.id+':'+d.revision} className="pay-source">
   <Source s={d.source}/><AccountantAssignment draft={d} context={c} busy={busy} act={act} name={accountantName}/>
  </div>)}
 </details>}
 {sitePayroll===undefined&&requestedId===null&&requestedMonth===null&&(c.staffPublicationArchive===true
 ?<StaffPayslipHistory key={organizationId+':'+c.membershipId} context={c} busy={busy} accountantLink={accountantLink} onOpen={id=>void act('read/'+id)}/>
 :<details className="notice-box payslip-publications" open={c.role==='agency_admin'?undefined:true}><summary>{tx('published')}{c.role==='worker'?'':` (${c.published.length})`} </summary>{!c.published.length&&<p>{tx('nonePublished')}</p>}{c.published.map(p=><article key={p.id} className="notice-box"><Source s={p.document.source}/><p>{tx('issued')}: {new Date(p.issued_at).toLocaleString()}</p><PayslipAmounts value={p.document.calculation}/><button className="button button--outline" disabled={busy} onClick={()=>void act('read/'+p.id)}>{tx('open')}</button>{c.role==='worker'&&document?.id!==p.id&&<PayslipPdfButton publication={p} disabled={busy}/>}</article>)}{c.role==='worker'&&c.workerPublicationPage&&(cursors.length>0||c.workerPublicationPage.next)&&
  <div className="form-actions inbox-pagination" role="group" aria-label={paging.page}>
   <button type="button" className="button button--outline button--small" disabled={busy||!cursors.length}
    onClick={()=>W({organizationId,cursors:cursors.slice(0,-1)})}>{paging.previous}</button>
   <span aria-live="polite">{paging.page} {cursors.length+1}</span>
   <button type="button" className="button button--outline button--small" disabled={busy||!c.workerPublicationPage.next}
    onClick={()=>{const next=c.workerPublicationPage?.next;if(next)W({organizationId,cursors:[...cursors,next]})}}>{paging.next}</button>
  </div>}</details>)}
 {document&&document.document.source.agencyId===organizationId&&<AgencyBookDrawer id={'payslip-'+document.id} centered title={tx('document')} closeLabel={tt('close')} busy={busy} onClose={closeDocument} className="payslip-receipt"><Source s={document.document.source}/><PayslipAmounts value={document.document.calculation}/><p>{tx('immutable')}</p><PayslipPdfButton key={document.id} publication={document} disabled={busy}/></AgencyBookDrawer>}
 {c.role==='worker'&&<Preliminary/>}</>}</>}{notice&&<p role={notice==='saved'?'status':'alert'}>{notice==='saved'?tx('saved'):tt(notice)}</p>}<button className="button button--outline button--full" disabled={busy||status==='checking'} onClick={()=>{deepLink.current='';W({organizationId,cursors:[]});R(n=>n+1)}}>{tx('refresh')}</button></section>
}
export function PayslipsPage(){const {t}=useTranslation(),loc=useLocation(),org=loc.pathname.match(/^\/workspace\/([0-9a-f-]+)\/payslips$/)?.[1];const [revision,R]=useState(0),[access,A]=useState(0);return <RegistrationFrame title={t('canonicalPayslips.title')} lead={t('canonicalPayslips.lead')}>{!isWorkerLocal()&&<><PrivateAccess onOpened={()=>{A(n=>n+1);R(n=>n+1)}}/><StagingSessionPanel key={access} guided purpose="existing" audience="workspace" onChanged={()=>R(n=>n+1)}/></>}{org&&<><PayslipsPanel organizationId={org} revision={revision} showTitle={false}/><Link to={'/workspace/'+org}>{t('timecards.back')}</Link></>}</RegistrationFrame>}
