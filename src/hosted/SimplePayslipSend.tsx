import {loadPayEstimateSettings,type PayEstimateSetting} from './pay-estimate-settings';
import {applicableEstimate} from './worker-pay-estimate-form';
import {payrollWorkspaceCopy} from './payroll-workspace-copy';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {minutesLabel} from './timecards';
import {payslipsCall,parsePayslips,parsePublication,type PayContext} from './payslips';
import {blankSimplePay,buildSimpleIssuePlan,existingSimpleValues,issueSimplePlans,MAX_SIMPLE_PAYSLIPS,simplePayValues,simpleSavedGrossRate,simpleSourceGroups,type SimpleIssueResult,type SimplePayInput,type SimpleTarget} from './payslips-send';
import {PayslipAmounts,payslipMoney} from './PayslipAmounts';
import {payslipWorkflowCopy} from './payslip-workflow-copy';

type Edit={ids:string[];input:SimplePayInput;individual:boolean};
export function SimplePayslipSend({context,busy,label,onBusy,onContext,onOpenRates}:{context:PayContext;busy:boolean;label:(id:string)=>string;onBusy:(value:boolean)=>void;onContext:(value:PayContext)=>void;onOpenRates:()=>void}){
 const {t,i18n}=useTranslation(),tx=(key:string,args?:Record<string,unknown>)=>t('canonicalPayslips.simple.'+key,args??{}),k=(key:string)=>t('canonicalPayslips.'+key);
 const c=payslipWorkflowCopy(i18n.resolvedLanguage??'en');
 const words=payrollWorkspaceCopy(i18n.resolvedLanguage??'en');
 const groups=useMemo(()=>simpleSourceGroups(context,true),[context]);
 const sites=[...new Map(groups.map(g=>[g.siteId,g.siteName]))].sort((a,b)=>a[1].localeCompare(b[1],i18n.language));
 const [site,Site]=useState(''),[key,Key]=useState(''),[picked,Picked]=useState<string[]>([]),[draftPicked,DraftPicked]=useState<string[]>([]);
 const [edit,E]=useState<Edit>(),[confirmation,Confirm]=useState<string[]>([]);
 const [result,Result]=useState<SimpleIssueResult[]>([]),[notice,Notice]=useState(''),[phase,Phase]=useState<'prepare'|'publish'>();
 const running=useRef(false),draftSection=useRef<HTMLElement>(null),editor=useRef<HTMLElement>(null);
 const activeSite=site||(sites.length===1?sites[0][0]:'');
 const periods=groups.filter(g=>g.siteId===activeSite);
 const group=periods.find(g=>g.key===key)??periods[0];
 const list=group?.targets??[];
 const pending=list.filter(target=>!target.draft);
 const drafts=list.filter(target=>!!target.draft);
 const ready=drafts.filter(target=>target.draft?.calculation&&simplePayValues(target,existingSimpleValues(target.draft)));
 const locked=busy||!!phase||context.settings?.enabled!==true;
 const activeOrg=context.organizationId;
 const [base,Base]=useState<PayEstimateSetting[]>([]),[loadFailed,LoadFailed]=useState(false),[payGroup,PayGroup]=useState(''),[query,Query]=useState(''),[focused,Focus]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  const load=()=>{void loadPayEstimateSettings(activeOrg,controller.signal).then(v=>{if(!controller.signal.aborted){Base(v);LoadFailed(false)}}).catch(()=>{if(!controller.signal.aborted){Base([]);LoadFailed(true)}})};
  load();window.addEventListener('timeax-pay-estimate-settings-changed',load);
  return()=>{controller.abort();window.removeEventListener('timeax-pay-estimate-settings-changed',load)};
 },[activeOrg]);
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
 const sent=context.published.filter(p=>group&&p.document.source.siteId===group.siteId&&p.document.source.dateFrom<=group.dateTo&&group.dateFrom<=p.document.source.dateTo);
 const baseByWorker=useMemo(()=>{
  const index=new Map<string,PayEstimateSetting[]>();
  for(const b of base){const prior=index.get(b.workerId);if(prior)prior.push(b);else index.set(b.workerId,[b])}
  return index;
 },[base]);
 const baseRate=(target:SimpleTarget)=>{
  const id=target.source.workerKey,items=baseByWorker.get(id)??[];
  const months=[...new Set(target.source.rows.map(r=>r.data.localDate.slice(0,7)))];
  const rates=months.map(month=>applicableEstimate(items,id,month)),first=rates[0];
  return first&&rates.every(r=>r?.basis===first.basis&&r.rateCents===first.rateCents)?first:undefined;
 };
 const defaultInput=(target:SimpleTarget)=>{
  if(target.draft?.calculation)return existingSimpleValues(target.draft);
  const rate=baseRate(target);
  return rate?.basis==='gross'?{...blankSimplePay(),grossRateOverride:(rate.rateCents/100).toFixed(2)}:blankSimplePay();
 };
 function resetSelection(){PayGroup('');Query('');Focus('');Picked([]);DraftPicked([]);E(undefined);Confirm([]);Result([]);Notice('')}
 function toggle(items:string[],id:string){return items.includes(id)?items.filter(x=>x!==id):items.length<MAX_SIMPLE_PAYSLIPS?[...items,id]:items}
 function openEdit(ids:string[],individual:boolean){
  if(locked||edit||confirmation.length||!ids.length||ids.length>MAX_SIMPLE_PAYSLIPS)return;
  const target=individual?list.find(x=>x.source.workerKey===ids[0]):undefined;
  Confirm([]);Result([]);Notice('');
  Focus(ids[0]);E({ids,individual,input:target?defaultInput(target):blankSimplePay()});
  requestAnimationFrame(()=>editor.current?.querySelector('input')?.focus());
 }
 const name=(target:SimpleTarget)=>target.source.workerLabel?.name?target.source.workerLabel.name:label(target.source.workerKey);
 function rate(target:SimpleTarget){
  const calc=target.draft?.calculation;
  const saved=simpleSavedGrossRate(target),baseTerm=baseRate(target);
  if(!calc&&baseTerm)return payslipMoney(baseTerm.rateCents)+' / h '+k(baseTerm.basis);
  return calc?.mode==='gross-rate'&&calc.amountCents!==null?payslipMoney(calc.amountCents)+' / h':saved?saved+' PLN / h':target.rates?.length?tx('savedShiftRates'):c.noRate;
 }
 const planFor=(ids:string[],input?:SimplePayInput)=>new Map(ids.flatMap(id=>{
  const target=list.find(x=>x.source.workerKey===id);return target?[[id,input??existingSimpleValues(target.draft)] as const]:[];
 }));
 const preparedInput=(target:SimpleTarget,input:SimplePayInput):SimplePayInput=>{
  const term=baseRate(target);
  return input.grossRateOverride===undefined&&term?.basis==='gross'&&!target.draft?.calculation
   ?{...input,grossRateOverride:(term.rateCents/100).toFixed(2)}:input;
 };
 const selectedPlan=new Map<string,SimplePayInput>(edit?edit.ids.flatMap(id=>{
  const target=list.find(x=>x.source.workerKey===id);return target?[[id,preparedInput(target,edit.input)] as const]:[];
 }):[]);
 const editTarget=edit?.individual?list.find(x=>x.source.workerKey===edit.ids[0]):undefined;
 const validEdit=!!edit&&selectedPlan.size===edit.ids.length&&[...selectedPlan].every(([id,input])=>simplePayValues(list.find(x=>x.source.workerKey===id)!,input));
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
   const outcome=await issueSimplePlans(batch,(action,body)=>payslipsCall(activeOrg,action,body),value=>parsePublication(value,activeOrg),undefined,operation);
   Result(outcome);
   const affected=new Set(outcome.filter(x=>x.status==='saved'||x.status==='issued').map(x=>x.memberId));
   if(operation==='prepare'){Picked(ids=>ids.filter(id=>!affected.has(id)));E(undefined)}
   else{DraftPicked(ids=>ids.filter(id=>!affected.has(id)));Confirm([])}
   try{onContext(await refresh());if(operation==='prepare'&&affected.size)requestAnimationFrame(()=>draftSection.current?.focus())}catch{Notice('refreshFailed')}
  }catch{Notice('refreshFailed')}
  finally{running.current=false;Phase(undefined);onBusy(false)}
 }
 function update(next:(input:SimplePayInput)=>SimplePayInput){E(old=>old?{...old,input:next(old.input)}:old)}
 const requestPublish=(ids:string[])=>{if(!locked&&!edit&&!confirmation.length&&ids.length&&ids.length<=MAX_SIMPLE_PAYSLIPS){E(undefined);Confirm(ids);Notice('');Result([])}};
 const matches=(target:SimpleTarget)=>inGroup(target.source.workerKey)&&name(target).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
 const pendingShown=pending.filter(matches),draftsShown=drafts.filter(matches),readyShown=ready.filter(matches);
 const previewTarget=list.find(x=>x.source.workerKey===focused&&(!edit||edit.ids.includes(focused)))??(edit?list.find(x=>x.source.workerKey===edit.ids[0]):undefined);
 const previewPay=previewTarget&&simplePayValues(previewTarget,edit?preparedInput(previewTarget,edit.input):defaultInput(previewTarget));
 const draftSelection=readyShown.map(x=>x.source.workerKey).filter(id=>draftPicked.includes(id));
 return <section className="notice-box simple-payslip-send" aria-busy={!!phase}>
  <h3>{c.title}</h3><p>{c.intro}</p>
  {!context.settings?.enabled&&<p role="status">{tx('disabled')} <button type="button" className="button button--outline button--small" onClick={onOpenRates}>{c.openSettings}</button></p>}
  {!groups.length?<><p>{tx(context.sources.length?'notEligible':'noSource')}</p><Link className="button button--outline" to={'/workspace/'+activeOrg+'/timecards'}>{k('openTimecards')}</Link></>:
  <>
   <section className="payroll-flow-panel"><h4>{c.sites}</h4>
    <label className="field-label">{c.site}<select value={activeSite} disabled={locked||!!edit||!!confirmation.length} onChange={e=>{Site(e.target.value);Key('');resetSelection()}}>
      <option value="">{k('choose')}</option>{sites.map(([id,title])=><option key={id} value={id}>{title}</option>)}
    </select></label>
    {group&&<label className="field-label">{c.period}<select value={group.key} disabled={locked||!!edit||!!confirmation.length} onChange={e=>{Key(e.target.value);resetSelection()}}>
     {periods.map(g=><option key={g.key} value={g.key}>{g.dateFrom} – {g.dateTo} · {k(g.kind)}</option>)}
    </select></label>}
   </section>
   {group&&<div className="payroll-workspace">
    <div className="payroll-workspace__settings">
    {edit&&(!edit.individual||editTarget)&&<section ref={editor} className="payroll-flow-panel"><h4>{editTarget?name(editTarget):c.setSelected+' ('+edit.ids.length+')'}</h4>
     <form className="auth-form" onSubmit={e=>{e.preventDefault();if(validEdit)void execute('prepare',selectedPlan)}}>
      <label className="field-label">{tx('editableGrossRate')}<input inputMode="decimal" maxLength={10} disabled={locked} placeholder={editTarget?(baseRate(editTarget)?.basis==='gross'?(baseRate(editTarget)!.rateCents/100).toFixed(2):simpleSavedGrossRate(editTarget))??'30,00':'30,00'}
       value={edit.input.grossRateOverride??''} onChange={e=>{const value=e.target.value;update(input=>({...input,grossRateOverride:value||undefined}))}}/></label>
      <p className="muted-copy">{editTarget&&baseRate(editTarget)?.basis==='net'?words.netOnly:c.rateHint}</p><h4>{k('deductions')}</h4>
      {edit.input.deductions.map((d,i)=><div key={i} className="pay-deduction">
       <label className="field-label">{k('deductionName')}<input maxLength={80} disabled={locked} placeholder={k('deductionExample')} value={d.name} onChange={e=>{const value=e.target.value;update(input=>({...input,deductions:input.deductions.map((x,j)=>j===i?{...x,name:value}:x)}))}}/></label>
       <label className="field-label">{k('deductionAmount')}<input inputMode="decimal" maxLength={11} disabled={locked} value={d.amount} onChange={e=>{const value=e.target.value;update(input=>({...input,deductions:input.deductions.map((x,j)=>j===i?{...x,amount:value}:x)}))}}/></label>
       {edit.input.deductions.length>1&&<button type="button" className="button button--outline" disabled={locked} onClick={()=>update(input=>({...input,deductions:input.deductions.filter((_,j)=>j!==i)}))}>{k('remove')}</button>}
      </div>)}
      <button type="button" className="button button--outline" disabled={locked||edit.input.deductions.length>=20} onClick={()=>update(input=>({...input,deductions:[...input.deductions,{name:'',amount:''}]}))}>+ {k('addDeduction')}</button>

      {!validEdit&&<p role="status">{c.completeInputs}</p>}
      <div className="form-actions"><button type="submit" className="button button--primary" disabled={locked||!validEdit}>{phase==='prepare'?c.saving:c.saveDraft}</button>
       <button type="button" className="button button--outline" disabled={locked} onClick={()=>E(undefined)}>{t('common.cancel')}</button></div>
     </form>
    </section>}
    {!edit&&<section className="payroll-flow-panel">
      <h4>{c.setSelected}</h4><p>{c.rateHint}</p>
      <button type="button" className="button button--primary" disabled={locked||!picked.length} onClick={()=>openEdit(picked,false)}>{c.setSelected} ({picked.length})</button>
      {loadFailed&&<p role="status">{words.loadFailed}</p>}
    </section>}
    </div>
    <div className="payroll-workspace__aside">
     <section className="payroll-flow-panel">
      <h4>{words.title}</h4>
      {!previewTarget&&<p>{words.chooseWorker}</p>}
      {previewTarget&&<article className="notice-box payroll-live-preview" aria-live="polite">
       <strong>{name(previewTarget)}</strong><p>{group.siteName} · {group.dateFrom} – {group.dateTo}</p>
       {edit&&!edit.individual&&<label className="field-label">{tx('workers')}<select value={previewTarget.source.workerKey} onChange={e=>Focus(e.target.value)}>
        {list.filter(x=>edit.ids.includes(x.source.workerKey)).map(x=><option value={x.source.workerKey} key={x.source.workerKey}>{name(x)}</option>)}
       </select></label>}
       {previewPay?<PayslipAmounts value={{...previewPay,...previewPay.values,paidMinutes:previewTarget.source.paidMinutes}}/>:<p>{baseRate(previewTarget)?.basis==='net'?words.netOnly:words.invalid}</p>}
      </article>}
      <label className="field-label">{words.group}<select value={payGroup} disabled={locked||!!edit||!!confirmation.length} onChange={e=>{PayGroup(e.target.value);Picked([]);DraftPicked([]);E(undefined);Confirm([]);Focus('')}}>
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
        <button type="button" className="monthly-worker-toggle" disabled={locked||!!edit} onClick={()=>openEdit([id],true)}>{name(target)}</button>
        <span>{groupName(id)} · {minutesLabel(target.source.paidMinutes)} · {rate(target)}</span></li>
      })}</ul>
     </>}
    </section>
    <section className="payroll-flow-panel" tabIndex={-1} ref={draftSection}><h4>{k('drafts')} ({draftsShown.length})</h4>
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
        <button type="button" className="monthly-worker-toggle" disabled={locked||!!edit} onClick={()=>openEdit([id],true)}>{name(target)}</button>
        <span>{groupName(id)} · {rate(target)} · {calc?k('net')+': '+payslipMoney(calc.netCents):c.incomplete}</span>
        {calc?.deductions.length?<small>{calc.deductions.map(d=>d.name+': '+payslipMoney(d.cents)).join(' · ')}</small>:null}
        <button type="button" className="button button--outline button--small" disabled={locked||!!edit||!canSend} onClick={()=>requestPublish([id])}>{c.sendOne}</button></li>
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
    <section className="payroll-flow-panel"><h4>{words.sent} ({sent.filter(p=>inGroup(p.document.source.workerKey)).length})</h4>
     <ul className="payroll-flow-list">{sent.filter(p=>inGroup(p.document.source.workerKey)).map(p=>{
      const source=p.document.source;
      return <li key={p.id}><strong>{source.workerLabel?.name||label(source.workerKey)}</strong><span>{groupName(source.workerKey)} · {payslipMoney(p.document.calculation.netCents)} · {new Date(p.issued_at).toLocaleDateString(i18n.language)}</span></li>;
     })}</ul>
    </section>
    </div>
   </div>}
  </>}
  {notice&&<p role="alert">{tx(notice)}</p>}
  {!!result.length&&<div role="status"><p>{result.some(x=>x.status==='saved')?c.saved+': '+result.filter(x=>x.status==='saved').length+' / '+result.length:result.some(x=>x.status==='issued')?tx('result',{sent:result.filter(x=>x.status==='issued').length,count:result.length}):c.noChanges}</p>
   {result.some(x=>x.status!=='issued'&&x.status!=='saved')&&<ul>{result.filter(x=>x.status!=='issued'&&x.status!=='saved').map(x=><li key={x.memberId}>{label(x.memberId)}: {tx('status.'+x.status)}</li>)}</ul>}
  </div>}
 </section>
}
