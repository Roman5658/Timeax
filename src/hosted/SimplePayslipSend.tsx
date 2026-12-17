import {payrollNameMatches,receivedPayrollCopy} from './received-payroll-scope';
import {payslipTimecardCopy} from './payslip-timecard-copy';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {loadPayEstimateSettings,type PayEstimateSetting} from './pay-estimate-settings';
import {payrollWorkspaceCopy} from './payroll-workspace-copy';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {minutesLabel} from './timecards';
import {payslipsCall,parsePayslips,parsePublication,type PayContext,type PayPublication} from './payslips';
import {blankSimplePay,buildSimpleIssuePlan,existingSimpleValues,issueSimplePlans,MAX_SIMPLE_PAYSLIPS,simplePayValues,simpleSavedGrossRate,simpleSourceGroups,simpleTimecardDefaults,scopeSimplePayslipGroups,type SimpleIssueResult,type SimplePayInput,type SimpleTarget} from './payslips-send';
import {PayslipAmounts,payslipMoney} from './PayslipAmounts';
import {payslipIssueMessage} from './payslip-issue-copy';
import {getSiteSheetPayrollCopy,scopeCanonicalMonthPayroll,scopedPayrollWorkerIds,type SiteSheetPayrollWorkers} from './site-sheet-payroll-scope';
import {getDraftRatePeriodCopy,monthlyDraftRateWindow} from './draft-rate-period-editor';
import {datedRatesFromRanges,rangesFromDatedRates,type DraftRateRange} from './draft-rate-overrides';
import {PayslipDatedRateFields} from './PayslipDatedRateFields';
import {loadStaffPublicationPeriod} from './staff-payslip-history';
import {payslipWorkflowCopy} from './payslip-workflow-copy';

type Placement={left:number;top:number;width:number;side:'left'|'right'};
type Edit={ids:string[];input:SimplePayInput;rateRanges?:DraftRateRange[];individual:boolean;deductionsEdited?:boolean;placement?:Placement};
export function SimplePayslipSend({context,busy,label,onBusy,onContext,onEnable,requestedId,onDeleteDraft,requestedMonth=null,siteSheet,fromReceipt=false}:{requestedId:string|null;requestedMonth?:string|null;siteSheet?:SiteSheetPayrollWorkers;fromReceipt?:boolean;context:PayContext;busy:boolean;label:(id:string)=>string;onBusy:(value:boolean)=>void;onContext:(value:PayContext)=>void;onEnable:()=>void;onDeleteDraft:(id:string,revision:number)=>void}){
 const {t,i18n}=useTranslation(),tx=(key:string,args?:Record<string,unknown>)=>t('canonicalPayslips.simple.'+key,args??{}),k=(key:string)=>t('canonicalPayslips.'+key);
 const c=payslipWorkflowCopy(i18n.resolvedLanguage??'en');
 const words=payrollWorkspaceCopy(i18n.resolvedLanguage??'en');
 const datedCopy=getDraftRatePeriodCopy(i18n.resolvedLanguage??'en');
 const siteCopy=getSiteSheetPayrollCopy(i18n.resolvedLanguage??'en');
 const scopedWorkers=useMemo(()=>siteSheet?scopedPayrollWorkerIds(siteSheet.workerIds):undefined,[siteSheet]);
 const groups=useMemo(()=>scopeCanonicalMonthPayroll(scopeSimplePayslipGroups(simpleSourceGroups(context,true),requestedId),requestedMonth,siteSheet?.workerIds),[context,requestedId,requestedMonth,siteSheet]);
 const sites=[...new Map(groups.map(g=>[g.siteId,g.siteName]))].sort((a,b)=>a[1].localeCompare(b[1],i18n.language));
 const [site,Site]=useState(''),[key,Key]=useState(''),[picked,Picked]=useState<string[]>([]),[draftPicked,DraftPicked]=useState<string[]>([]);
 const [edit,E]=useState<Edit>(),[confirmation,Confirm]=useState<string[]>([]);
 const [result,Result]=useState<SimpleIssueResult[]>([]),[notice,Notice]=useState(''),[phase,Phase]=useState<'prepare'|'publish'>();
 const running=useRef(false),leftPanel=useRef<HTMLDivElement>(null),rightPanel=useRef<HTMLDivElement>(null),previewCard=useRef<HTMLElement>(null);
 const activeSite=site||(sites.length===1?sites[0][0]:'');
 const periods=groups.filter(g=>g.siteId===activeSite);
 const group=periods.find(g=>g.key===key)??periods[0];
 const list=group?.targets??[];
 const pending=list.filter(target=>!target.draft);
 const drafts=list.filter(target=>!!target.draft);
 const ready=drafts.filter(target=>target.draft?.calculation&&simplePayValues(target,existingSimpleValues(target.draft)));
 const receiptCopy=receivedPayrollCopy(i18n.resolvedLanguage??'en');
 const locked=busy||!!phase||context.settings?.enabled!==true;
 const activeOrg=context.organizationId;
 const [base,Base]=useState<PayEstimateSetting[]>([]),[loadFailed,LoadFailed]=useState(false),[baseLoaded,BaseLoaded]=useState(false),[termsRetry,TermsRetry]=useState(0),[payGroup,PayGroup]=useState(''),[query,Query]=useState(''),[focused,Focus]=useState(''),[focusedSent,FocusSent]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  const load=()=>{void loadPayEstimateSettings(activeOrg,AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])).then(v=>{if(!controller.signal.aborted){Base(v);BaseLoaded(true);LoadFailed(false)}}).catch(()=>{if(!controller.signal.aborted){Base([]);BaseLoaded(false);LoadFailed(true)}})};
  BaseLoaded(false);LoadFailed(false);load();window.addEventListener('timeax-pay-estimate-settings-changed',load);
  return()=>{controller.abort();window.removeEventListener('timeax-pay-estimate-settings-changed',load)};
 },[activeOrg,termsRetry]);
 const workerGroups=useMemo(()=>{
  const found=new Map<string,PayContext['groupAssignments'][number]>();
  for(const a of context.groupAssignments){
   if(!group||a.effective_on>group.dateTo)continue;
   const old=found.get(a.member_id);if(!old||old.effective_on<a.effective_on)found.set(a.member_id,a);
  }
  return found;
 },[context.groupAssignments,group]);
 const inGroup=(id:string)=>!payGroup||(workerGroups.get(id)?.group_id??'-')===payGroup;
 const groupName=(id:string)=>context.groups.find(g=>g.id===workerGroups.get(id)?.group_id)?.name??words.ungrouped;
 const selectedPeriodKey=group&&context.staffPublicationArchive===true?context.membershipId+':'+group.key+':'+(requestedId??'all'):undefined;
 const [periodDocuments,PeriodDocuments]=useState<{key:string;rows:PayPublication[]|null}>();
 const [periodVersion,ReloadPeriod]=useState(0);
 const periodResult=periodDocuments?.key===selectedPeriodKey?periodDocuments?.rows:undefined;
 useEffect(()=>{
  if(!selectedPeriodKey||!group)return;
  const abort=new AbortController();
  PeriodDocuments(undefined);
  void loadStaffPublicationPeriod(context,{...group,exactSource:requestedId!==null},AbortSignal.any([abort.signal,AbortSignal.timeout(10000)]))
   .then(rows=>{if(!abort.signal.aborted)PeriodDocuments({key:selectedPeriodKey,rows})})
   .catch(()=>{if(!abort.signal.aborted)PeriodDocuments({key:selectedPeriodKey,rows:null})});
  return()=>abort.abort();
 },[context,group,selectedPeriodKey,requestedId,periodVersion]);
 const sent=(selectedPeriodKey?periodResult??[]:context.published).filter(p=>group&&(!scopedWorkers||scopedWorkers.has(p.document.source.workerKey))&&(requestedId===null||p.document.source.sourceId===requestedId)&&(group.factoryMonthly?p.document.source.kind==='factory':p.document.source.siteId===group.siteId)&&p.document.source.dateFrom<=group.dateTo&&group.dateFrom<=p.document.source.dateTo);
 const baseByWorker=useMemo(()=>{
  const index=new Map<string,PayEstimateSetting[]>();
  for(const b of base){const prior=index.get(b.workerId);if(prior)prior.push(b);else index.set(b.workerId,[b])}
  return index;
 },[base]);
 const defaults=(target:SimpleTarget)=>simpleTimecardDefaults(target.source,baseByWorker.get(target.source.workerKey)??[],context.sources);
 const baseRate=(target:SimpleTarget)=>defaults(target).rate;
 const defaultInput=(target:SimpleTarget):SimplePayInput=>target.draft?.calculation||target.suggestedCalculation?existingSimpleValues(target.draft,target.suggestedCalculation):defaults(target).input;
 function resetSelection(){FocusSent('');PayGroup('');Query('');Focus('');Picked([]);DraftPicked([]);E(undefined);Confirm([]);Result([]);Notice('')}
 function toggle(items:string[],id:string){return items.includes(id)?items.filter(x=>x!==id):items.length<MAX_SIMPLE_PAYSLIPS?[...items,id]:items}
 function openEdit(ids:string[],individual:boolean,button:HTMLElement){
  if(locked||!baseLoaded||edit||confirmation.length||!ids.length||ids.length>MAX_SIMPLE_PAYSLIPS)return;
  const target=individual?list.find(x=>x.source.workerKey===ids[0]):undefined;
  Confirm([]);Result([]);Notice('');
  const other=(individual?leftPanel:rightPanel).current?.getBoundingClientRect();
  const placement=other&&other.width>=270?{left:other.left,top:button.getBoundingClientRect().top-12,width:other.width,side:individual?'left' as const:'right' as const}:undefined;
  const source=target?.source;
  const prior=target?defaultInput(target):blankSimplePay();
  const restored=context.factoryRatePeriodsEnabled===true&&source&&prior.datedGrossRates?rangesFromDatedRates(source.dateFrom.slice(0,7),prior.datedGrossRates):undefined;
  const input=restored?{...prior,grossRateOverride:restored.baseRate,datedGrossRates:undefined}:prior;
  FocusSent('');Focus(ids[0]);E({ids,individual,input,rateRanges:restored?.ranges,placement});
 }
 const name=(target:SimpleTarget)=>target.source.workerLabel?.name?target.source.workerLabel.name:label(target.source.workerKey);
 function rate(target:SimpleTarget){
  const calc=target.draft?.calculation??target.suggestedCalculation;
  const saved=simpleSavedGrossRate(target),baseTerm=baseRate(target);
  if(calc?.mode==='gross-periods')return datedCopy.label;
  if(!calc&&baseTerm)return payslipMoney(baseTerm.rateCents)+' / h '+k(baseTerm.basis);
  return calc?.mode==='gross-rate'&&calc.amountCents!==null?payslipMoney(calc.amountCents)+' / h':saved?saved+' PLN / h':target.rates?.length?tx('savedShiftRates'):c.noRate;
 }
 const planFor=(ids:string[],input?:SimplePayInput)=>new Map(ids.flatMap(id=>{
  const target=list.find(x=>x.source.workerKey===id);return target?[[id,input??existingSimpleValues(target.draft)] as const]:[];
 }));
 const preparedInput=(target:SimpleTarget,current:Edit):SimplePayInput=>{
  const original=defaultInput(target);
  const generated=current.individual&&current.rateRanges?.length
   ?datedRatesFromRanges(target.source.dateFrom.slice(0,7),current.input.grossRateOverride??'',current.rateRanges)??[]:undefined;
  const datedGrossRates=current.individual?(generated===undefined?current.input.datedGrossRates:generated.length===1?undefined:generated):original.datedGrossRates;
  return {...current.input,datedGrossRates,grossRateOverride:datedGrossRates?undefined:current.input.grossRateOverride??original.grossRateOverride,
   deductions:current.individual||current.deductionsEdited?current.input.deductions:original.deductions};
 };
 const selectedPlan=new Map<string,SimplePayInput>(edit?edit.ids.flatMap(id=>{
  const target=list.find(x=>x.source.workerKey===id);return target?[[id,preparedInput(target,edit)] as const]:[];
 }):[]);
 const editTarget=edit?.individual?list.find(x=>x.source.workerKey===edit.ids[0]):undefined;
 const datedWindow=context.factoryRatePeriodsEnabled===true?monthlyDraftRateWindow(editTarget?.source):undefined;
 const grossPlaceholder=editTarget?(baseRate(editTarget)?.basis==='gross'?(baseRate(editTarget)!.rateCents/100).toFixed(2):simpleSavedGrossRate(editTarget)):undefined;
 const preserveBatchRates=!!edit&&!edit.individual&&edit.ids.some(id=>list.some(target=>target.source.workerKey===id&&defaultInput(target).datedGrossRates));
 const ranges=edit?.rateRanges??[];
 const validRanges=!ranges.length||!!datedWindow&&!!datedRatesFromRanges(datedWindow.from.slice(0,7),edit?.input.grossRateOverride??'',ranges);
 const validEdit=!!edit&&!edit.input.datedGrossRates&&validRanges&&selectedPlan.size===edit.ids.length&&[...selectedPlan].every(([id,input])=>simplePayValues(list.find(x=>x.source.workerKey===id)!,input));
 async function execute(operation:'prepare'|'publish',plan:ReadonlyMap<string,SimplePayInput>){
  if(running.current||locked||!group||!plan.size)return;
  running.current=true;Phase(operation);onBusy(true);Result([]);Notice('');
  const refresh=async()=>{
   const next=parsePayslips(await payslipsCall(activeOrg,'context'),activeOrg);
   if(next.role!=='agency_admin'||next.membershipId!==context.membershipId)throw Error('denied');
   return next;
  };
  try{
   const fresh=await refresh(),batch=buildSimpleIssuePlan(group,fresh,plan);
   if(!batch){Notice('changed');onContext(fresh);return}
   if(operation==='prepare'){
    const latest=await loadPayEstimateSettings(activeOrg,AbortSignal.timeout(10000));
    const terms=(source:SimpleTarget['source'],values:PayEstimateSetting[],sources:PayContext['sources'])=>JSON.stringify(simpleTimecardDefaults(source,values,sources));
    if(batch.some(({target})=>!target.draft?.calculation&&terms(target.source,latest,fresh.sources)!==terms(target.source,base,context.sources))){
     Base(latest);E(undefined);Notice('changed');onContext(fresh);return;
    }
   }
   const outcome=await issueSimplePlans(batch,(action,body)=>payslipsCall(activeOrg,action,body),value=>parsePublication(value,activeOrg),undefined,operation);
   Result(outcome);
   const affected=new Set(outcome.filter(x=>x.status==='saved'||x.status==='issued').map(x=>x.memberId));
   if(operation==='prepare'&&affected.size){
    Picked(ids=>ids.filter(id=>!affected.has(id)));Focus(id=>affected.has(id)?id:[...affected][0]);E(undefined);
    requestAnimationFrame(()=>previewCard.current?.focus({preventScroll:true}));
   }
   else if(operation==='publish'){DraftPicked(ids=>ids.filter(id=>!affected.has(id)));Confirm([])}
   try{onContext(await refresh())}catch{Notice('refreshFailed')}
  }catch{Notice('refreshFailed')}
  finally{running.current=false;Phase(undefined);onBusy(false)}
 }
 function update(next:(input:SimplePayInput)=>SimplePayInput,deduction=false){E(old=>old?{...old,input:next(old.input),deductionsEdited:old.deductionsEdited||deduction}:old)}
 const requestPublish=(ids:string[])=>{if(!locked&&!edit&&!confirmation.length&&ids.length&&ids.length<=MAX_SIMPLE_PAYSLIPS){E(undefined);Confirm(ids);Notice('');Result([])}};
 const matches=(target:SimpleTarget)=>inGroup(target.source.workerKey)&&payrollNameMatches(name(target),query);
 const sentShown=sent.filter(p=>{const s=p.document.source;return inGroup(s.workerKey)&&payrollNameMatches(s.workerLabel?.name||label(s.workerKey),query)});
 const pendingShown=pending.filter(matches),draftsShown=drafts.filter(matches),readyShown=ready.filter(matches);
 const previewTarget=list.find(x=>x.source.workerKey===focused&&(!edit||edit.ids.includes(focused)))??(edit?list.find(x=>x.source.workerKey===edit.ids[0]):undefined);
 const sentPreview=sent.find(p=>p.id===focusedSent);
 const previewPay=previewTarget&&simplePayValues(previewTarget,edit?preparedInput(previewTarget,edit):defaultInput(previewTarget));
 const computed=previewPay&&previewTarget?{...previewPay,...previewPay.values,paidMinutes:previewTarget.source.paidMinutes}:undefined;
 const previewAmounts=edit?computed:sentPreview?.document.calculation??previewTarget?.draft?.calculation??computed;
 function chooseWorker(target:SimpleTarget){
  FocusSent('');Focus(target.source.workerKey);
  requestAnimationFrame(()=>previewCard.current?.focus({preventScroll:true}));
 }
 function previewBody(inEditor=false){
  const source=sentPreview?.document.source??previewTarget?.source;
  if(!source)return <p>{words.chooseWorker}</p>;
  return <>
   <strong>{sentPreview?(source.workerLabel?.name||label(source.workerKey)):name(previewTarget!)}</strong>
   <p>{source.siteName} · {source.dateFrom} – {source.dateTo}</p>
   {edit&&!edit.individual&&inEditor&&<label className="field-label">{tx('workers')}<select value={source.workerKey} onChange={e=>Focus(e.target.value)}>
    {list.filter(x=>edit.ids.includes(x.source.workerKey)).map(x=><option value={x.source.workerKey} key={x.source.workerKey}>{name(x)}</option>)}
   </select></label>}
   {previewAmounts?<PayslipAmounts value={previewAmounts}/>:<p>{minutesLabel(source.paidMinutes)} · {previewTarget&&baseRate(previewTarget)?.basis==='net'?words.netOnly:words.invalid}</p>}
  </>;
 }
 const draftSelection=readyShown.map(x=>x.source.workerKey).filter(id=>draftPicked.includes(id));
 return <section className="notice-box simple-payslip-send" aria-busy={!!phase}>
  <h3>{c.title}</h3>{siteSheet?<><p><strong>{fromReceipt?receiptCopy.heading:siteCopy.heading}: {siteSheet.name}, {siteSheet.month}</strong></p><p>{siteCopy.note}</p></>:<p>{c.intro}</p>}
  {!context.settings?.enabled&&(requestedId===null||groups.length>0)&&<p role="status">{tx('disabled')} <button type="button" className="button button--outline button--small" disabled={busy||!context.settings} onClick={onEnable}>{k('enabled')}</button></p>}
  {(requestedId!==null||requestedMonth!==null)&&<Link className="button button--outline" to={'/workspace/'+activeOrg+'/payslips'}>{t('timecards.allPayslips')}</Link>}
  {(requestedId!==null||requestedMonth!==null)&&!groups.length?<p role="status">{t('timecards.requestedTimecardUnavailable')}</p>:!groups.length?<><p>{tx(context.sources.length?'notEligible':'noSource')}</p><Link className="button button--outline" to={'/workspace/'+activeOrg+'/timecards'}>{k('openTimecards')}</Link></>:
  <div className="payroll-workspace">
   <div ref={leftPanel} className="payroll-workspace__settings">
   {!siteSheet&&<section className="payroll-flow-panel"><h4>{c.sites}</h4>
    <label className="field-label">{c.site}<select value={activeSite} disabled={locked||!!edit||!!confirmation.length} onChange={e=>{Site(e.target.value);Key('');resetSelection()}}>
      <option value="">{k('choose')}</option>{sites.map(([id,title])=><option key={id} value={id}>{title}</option>)}
    </select></label>
    {group&&<label className="field-label">{c.period}<select value={group.key} disabled={locked||!!edit||!!confirmation.length} onChange={e=>{Key(e.target.value);resetSelection()}}>
     {periods.map(g=><option key={g.key} value={g.key}>{g.dateFrom} – {g.dateTo} · {k(g.kind)}</option>)}
    </select></label>}
   </section>}
    {group&&<section className="payroll-flow-panel">
      <h4>{c.setSelected}</h4><p>{c.rateHint}</p>
      <button type="button" className="button button--primary" disabled={locked||!!edit||!!confirmation.length||!picked.length||!baseLoaded} onClick={e=>openEdit(picked,false,e.currentTarget)} aria-haspopup="dialog">{c.setSelected} ({picked.length})</button>
      {loadFailed&&<p role="status">{words.loadFailed} <button type="button" className="button button--outline button--small" onClick={()=>TermsRetry(n=>n+1)}>{k('refresh')}</button></p>}
    </section>}
    </div>
    {group&&<div ref={rightPanel} className="payroll-workspace__aside">
     <section className="payroll-flow-panel">
      <h4>{words.title}</h4>
      <article ref={previewCard} tabIndex={-1} className="payroll-live-preview" aria-live="polite">{previewBody()}</article>
      <label className="field-label">{words.group}<select value={payGroup} disabled={locked||!!edit||!!confirmation.length} onChange={e=>{PayGroup(e.target.value);Picked([]);DraftPicked([]);E(undefined);Confirm([]);Focus('');FocusSent('')}}>
       <option value="">{words.allGroups}</option><option value="-">{words.ungrouped}</option>
       {context.groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
      </select></label>
      <label className="field-label">{words.search}<input value={query} disabled={locked||!!edit||!!confirmation.length} onChange={e=>{Query(e.target.value);Picked([]);DraftPicked([])}}/></label>
     </section>
    <section className="payroll-flow-panel"><h4>{tx('workers')}</h4>
     {!pendingShown.length?<p>{payGroup||query?words.unprepared+': 0':c.noneWorkers}</p>:<>
      <div className="form-actions">
       <button type="button" className="button button--outline" disabled={locked||!!edit||pendingShown.length>MAX_SIMPLE_PAYSLIPS} onClick={()=>Picked(pendingShown.map(x=>x.source.workerKey))}>{tx('selectAll')}</button>
       <button type="button" className="button button--outline" disabled={locked||!!edit||!picked.length} onClick={()=>Picked([])}>{k('clearPeople')}</button>
      </div>
      {pendingShown.length>MAX_SIMPLE_PAYSLIPS&&<p>{t('canonicalPayslips.batchLimit',{count:MAX_SIMPLE_PAYSLIPS})}</p>}
      <ul className="payroll-flow-list">{pendingShown.map(target=>{
       const id=target.source.workerKey;
       return <li key={id}><input type="checkbox" aria-label={name(target)} checked={picked.includes(id)} disabled={locked||!!edit||!picked.includes(id)&&picked.length>=MAX_SIMPLE_PAYSLIPS} onChange={()=>Picked(ids=>toggle(ids,id))}/>
        <button type="button" className="monthly-worker-toggle" disabled={locked||!!edit} onClick={()=>chooseWorker(target)} aria-pressed={focused===id&&!focusedSent}>{name(target)}</button>
        <span>{groupName(id)} · {minutesLabel(target.source.paidMinutes)} · {rate(target)}</span>
        <button type="button" className="button button--outline button--small" disabled={locked||!!edit||!!confirmation.length||!baseLoaded} onClick={e=>openEdit([id],true,e.currentTarget)} aria-haspopup="dialog" aria-label={words.edit+' '+name(target)}>{words.edit}</button></li>
      })}</ul>
     </>}
    </section>
    <section className="payroll-flow-panel"><h4>{k('drafts')} ({draftsShown.length})</h4>
     {!draftsShown.length?<p>{k('noDrafts')}</p>:<>
      <div className="form-actions">
       <button type="button" className="button button--outline" disabled={locked||!!edit||!draftSelection.length} onClick={()=>requestPublish(draftSelection)}>{c.sendSelected} ({draftSelection.length})</button>
       <button type="button" className="button button--primary" disabled={locked||!!edit||!readyShown.length||readyShown.length>MAX_SIMPLE_PAYSLIPS} onClick={()=>requestPublish(readyShown.map(x=>x.source.workerKey))}>{payGroup&&payGroup!=='-'&&!query?words.sendGroup:c.sendAll} ({readyShown.length})</button>
      </div>
      {readyShown.length>MAX_SIMPLE_PAYSLIPS&&<p>{t('canonicalPayslips.batchLimit',{count:MAX_SIMPLE_PAYSLIPS})}</p>}
      <ul className="payroll-flow-list">{draftsShown.map(target=>{
       const id=target.source.workerKey,calc=target.draft?.calculation;
       const canSend=ready.includes(target);
       return <li key={id}><input type="checkbox" aria-label={name(target)} checked={draftSelection.includes(id)} disabled={locked||!canSend||!draftSelection.includes(id)&&draftSelection.length>=MAX_SIMPLE_PAYSLIPS} onChange={()=>DraftPicked(ids=>toggle(ids,id))}/>
        <button type="button" className="monthly-worker-toggle" disabled={locked||!!edit} onClick={()=>chooseWorker(target)} aria-pressed={focused===id&&!focusedSent}>{name(target)}</button>
        <span>{groupName(id)} · {rate(target)} · {calc?k('net')+': '+payslipMoney(calc.netCents):c.incomplete}</span>
        {calc?.deductions.length?<small>{calc.deductions.map(d=>d.name+': '+payslipMoney(d.cents)).join(' · ')}</small>:null}
        <button type="button" className="button button--outline button--small" disabled={locked||!!edit||!!confirmation.length||!baseLoaded} onClick={e=>openEdit([id],true,e.currentTarget)} aria-haspopup="dialog" aria-label={words.edit+' '+name(target)}>{words.edit}</button>
        <button type="button" className="button button--outline button--small" disabled={locked||!!edit||!canSend} onClick={()=>requestPublish([id])}>{c.sendOne}</button>
        {target.draft&&<button type="button" className="button button--outline button--small" disabled={locked||!!edit||!!confirmation.length}
         onClick={()=>onDeleteDraft(target.draft!.id,target.draft!.revision)}>{payslipTimecardCopy(i18n.resolvedLanguage??'en').deleteDraft}</button>}</li>
      })}</ul>
     </>}
     {!!confirmation.length&&<div className="notice-box">
      <p>{tx('confirmation',{count:confirmation.length})}</p>
      <p>{confirmation.map(id=>list.find(x=>x.source.workerKey===id)).filter((x):x is SimpleTarget=>!!x).map(name).join(', ')}</p>
      <div className="form-actions">
       <button type="button" className="button button--primary" disabled={locked||confirmation.some(id=>!ready.some(x=>x.source.workerKey===id))} onClick={()=>void execute('publish',planFor(confirmation))}>{phase==='publish'?tx('sending'):c.confirmSend}</button>
       <button type="button" className="button button--outline" disabled={locked} onClick={()=>Confirm([])}>{t('common.cancel')}</button>
      </div>
     </div>}
    </section>
    <section className="payroll-flow-panel">
     {selectedPeriodKey&&!periodResult&&<p role={periodResult===null?'alert':'status'}>{t('timecards.'+(periodResult===null?'unavailable':'checking'))}{periodResult===null&&
      <> <button type="button" className="button button--outline button--small" onClick={()=>ReloadPeriod(n=>n+1)}>{k('refresh')}</button></>}</p>}
     <h4>{words.sent} ({sentShown.length})</h4>
     {group.factoryMonthly&&sentShown.length>0&&<p className="muted-copy">{receiptCopy.issued}</p>}
     <ul className="payroll-flow-list">{sentShown.map(p=>{
      const source=p.document.source;
      return <li key={p.id}><button type="button" className="monthly-worker-toggle" aria-pressed={focusedSent===p.id} onClick={()=>{Focus('');FocusSent(p.id);requestAnimationFrame(()=>previewCard.current?.focus({preventScroll:true}))}}>{source.workerLabel?.name||label(source.workerKey)}</button><span>{groupName(source.workerKey)} · {payslipMoney(p.document.calculation.netCents)} · {new Date(p.issued_at).toLocaleDateString(i18n.language)}</span></li>;
     })}</ul>
    </section>
    </div>}
  </div>}
  {edit&&(!edit.individual||editTarget)&&<AgencyBookDrawer centered placement={edit.placement} className="payroll-book" title={editTarget?name(editTarget):c.setSelected+' ('+edit.ids.length+')'} closeLabel={t('timecards.close')} busy={locked} onClose={()=>E(undefined)}>
     <form className="auth-form" onSubmit={e=>{e.preventDefault();if(validEdit)void execute('prepare',selectedPlan)}}>
      {edit.input.datedGrossRates?<p role="status">{t('timecards.requestedTimecardUnavailable')}</p>:<>
       <label className="field-label">{ranges.length?datedCopy.baseRate:tx('editableGrossRate')}<input inputMode="decimal" maxLength={10} disabled={locked} placeholder={grossPlaceholder??'30,00'}
        value={edit.input.grossRateOverride??''} onChange={e=>{const value=e.target.value;update(input=>({...input,grossRateOverride:value||undefined}))}}/></label>
       <p className="muted-copy">{editTarget&&baseRate(editTarget)?.basis==='net'?words.netOnly:c.rateHint}</p>
       {datedWindow&&<PayslipDatedRateFields ranges={ranges} window={datedWindow} language={i18n.resolvedLanguage??'en'} locked={locked} valid={validRanges}
        onChange={rateRanges=>E(previous=>previous?{...previous,rateRanges,input:{...previous.input,
          grossRateOverride:previous.input.grossRateOverride??grossPlaceholder}}:previous)}/>}
      </>}
      {preserveBatchRates&&<p className="muted-copy">{datedCopy.batch}</p>}
      <h3>{k('deductions')}</h3>
      {!edit.individual&&!edit.deductionsEdited&&<p>{payslipTimecardCopy(i18n.resolvedLanguage??'en').batchTimecardDefaults}</p>}
      {edit.ids.some(id=>list.some(x=>x.source.workerKey===id&&!x.draft?.calculation&&defaults(x).skippedDeductions))&&<p role="status">{payslipTimecardCopy(i18n.resolvedLanguage??'en').timecardDeductionScope}</p>}
      {edit.input.deductions.map((d,i)=><div key={i} className="pay-deduction">
       <label className="field-label">{k('deductionName')}<input maxLength={80} disabled={locked} placeholder={k('deductionExample')} value={d.name} onChange={e=>{const value=e.target.value;update(input=>({...input,deductions:input.deductions.map((x,j)=>j===i?{...x,name:value}:x)}),true)}}/></label>
       <label className="field-label">{k('deductionAmount')}<input inputMode="decimal" maxLength={11} disabled={locked} value={d.amount} onChange={e=>{const value=e.target.value;update(input=>({...input,deductions:input.deductions.map((x,j)=>j===i?{...x,amount:value}:x)}),true)}}/></label>
       {edit.input.deductions.length>1&&<button type="button" className="button button--outline" disabled={locked} onClick={()=>update(input=>({...input,deductions:input.deductions.filter((_,j)=>j!==i)}),true)}>{k('remove')}</button>}
      </div>)}
      <button type="button" className="button button--outline" disabled={locked||edit.input.deductions.length>=20} onClick={()=>update(input=>({...input,deductions:[...input.deductions,{name:'',amount:''}]}))}>+ {k('addDeduction')}</button>

      {!validEdit&&<p role="status">{c.completeInputs}</p>}
      <div className="form-actions"><button type="submit" className="button button--primary" disabled={locked||!validEdit}>{phase==='prepare'?c.saving:c.saveDraft}</button>
       </div>
     </form>
     <section className="payroll-book__preview"><h3>{words.title}</h3>{previewBody(true)}</section>
    </AgencyBookDrawer>}
  {notice&&<p role="alert">{tx(notice)}</p>}
  {!!result.length&&<div role="status"><p>{result.some(x=>x.status==='saved')?c.saved+': '+result.filter(x=>x.status==='saved').length+' / '+result.length:result.some(x=>x.status==='issued')?tx('result',{sent:result.filter(x=>x.status==='issued').length,count:result.length}):c.noChanges}</p>
   {result.some(x=>x.status!=='issued'&&x.status!=='saved')&&<ul>{result.filter(x=>x.status!=='issued'&&x.status!=='saved').map(x=><li key={x.memberId}>{list.find(target=>target.source.workerKey===x.memberId)?.source.workerLabel?.name||label(x.memberId)}: {payslipIssueMessage(i18n.resolvedLanguage??'en',x.reason,x.readyAt)??tx('status.'+x.status)}</li>)}</ul>}
  </div>}
 </section>
}
