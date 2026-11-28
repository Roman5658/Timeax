import {useMemo,useRef,useState} from 'react';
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
 const groups=useMemo(()=>simpleSourceGroups(context),[context]);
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
 function resetSelection(){Picked([]);DraftPicked([]);E(undefined);Confirm([]);Result([]);Notice('')}
 function toggle(items:string[],id:string){return items.includes(id)?items.filter(x=>x!==id):items.length<MAX_SIMPLE_PAYSLIPS?[...items,id]:items}
 function openEdit(ids:string[],individual:boolean){
  if(locked||!ids.length||ids.length>MAX_SIMPLE_PAYSLIPS)return;
  const target=individual?list.find(x=>x.source.workerKey===ids[0]):undefined;
  Confirm([]);Result([]);Notice('');
  E({ids,individual,input:target?existingSimpleValues(target.draft):blankSimplePay()});
  requestAnimationFrame(()=>editor.current?.querySelector('input')?.focus());
 }
 const name=(target:SimpleTarget)=>target.source.workerLabel?.name?target.source.workerLabel.name:label(target.source.workerKey);
 function rate(target:SimpleTarget){
  const calc=target.draft?.calculation;
  const saved=simpleSavedGrossRate(target);
  return calc?.mode==='gross-rate'&&calc.amountCents!==null?payslipMoney(calc.amountCents)+' / h':saved?saved+' PLN / h':target.rates?.length?tx('savedShiftRates'):c.noRate;
 }
 const planFor=(ids:string[],input?:SimplePayInput)=>new Map(ids.flatMap(id=>{
  const target=list.find(x=>x.source.workerKey===id);return target?[[id,input??existingSimpleValues(target.draft)] as const]:[];
 }));
 const selectedPlan=edit?planFor(edit.ids,edit.input):new Map<string,SimplePayInput>();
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
 function update(input:SimplePayInput){E(old=>old?{...old,input}:old)}
 const requestPublish=(ids:string[])=>{if(!locked&&ids.length&&ids.length<=MAX_SIMPLE_PAYSLIPS){E(undefined);Confirm(ids);Notice('');Result([])}};
 const draftSelection=ready.map(x=>x.source.workerKey).filter(id=>draftPicked.includes(id));
 return <section className="notice-box simple-payslip-send" aria-busy={!!phase}>
  <h3>{c.title}</h3><p>{c.intro}</p>
  {!context.settings?.enabled&&<p role="status">{tx('disabled')} <button type="button" className="button button--outline button--small" onClick={onOpenRates}>{c.openSettings}</button></p>}
  {!groups.length?<><p>{tx(context.sources.length?'notEligible':'noSource')}</p><Link className="button button--outline" to={'/workspace/'+activeOrg+'/timecards'}>{k('openTimecards')}</Link></>:
  <>
   <section className="payroll-flow-panel"><h4>{c.sites}</h4>
    <label className="field-label">{c.site}<select value={activeSite} disabled={locked} onChange={e=>{Site(e.target.value);Key('');resetSelection()}}>
      <option value="">{k('choose')}</option>{sites.map(([id,title])=><option key={id} value={id}>{title}</option>)}
    </select></label>
    {group&&<label className="field-label">{c.period}<select value={group.key} disabled={locked} onChange={e=>{Key(e.target.value);resetSelection()}}>
     {periods.map(g=><option key={g.key} value={g.key}>{g.dateFrom} – {g.dateTo} · {k(g.kind)}</option>)}
    </select></label>}
   </section>
   {group&&<>
    <section className="payroll-flow-panel"><h4>{tx('workers')}</h4>
     {!pending.length?<p>{c.noneWorkers}</p>:<>
      <div className="form-actions">
       <button type="button" className="button button--outline" disabled={locked||pending.length>MAX_SIMPLE_PAYSLIPS} onClick={()=>Picked(pending.map(x=>x.source.workerKey))}>{tx('selectAll')}</button>
       <button type="button" className="button button--outline" disabled={locked||!picked.length} onClick={()=>Picked([])}>{k('clearPeople')}</button>
       <button type="button" className="button button--primary" disabled={locked||!picked.length} onClick={()=>openEdit(picked,false)}>{c.setSelected} ({picked.length})</button>
      </div>
      {pending.length>MAX_SIMPLE_PAYSLIPS&&<p>{t('canonicalPayslips.batchLimit',{count:MAX_SIMPLE_PAYSLIPS})}</p>}
      <ul className="payroll-flow-list">{pending.map(target=>{
       const id=target.source.workerKey;
       return <li key={id}><input type="checkbox" aria-label={name(target)} checked={picked.includes(id)} disabled={locked||!picked.includes(id)&&picked.length>=MAX_SIMPLE_PAYSLIPS} onChange={()=>Picked(ids=>toggle(ids,id))}/>
        <button type="button" className="monthly-worker-toggle" disabled={locked} onClick={()=>openEdit([id],true)}>{name(target)}</button>
        <span>{minutesLabel(target.source.paidMinutes)} · {rate(target)}</span></li>
      })}</ul>
     </>}
    </section>
    {edit&&(!edit.individual||editTarget)&&<section ref={editor} className="payroll-flow-panel"><h4>{editTarget?name(editTarget):c.setSelected+' ('+edit.ids.length+')'}</h4>
     <form className="auth-form" onSubmit={e=>{e.preventDefault();if(validEdit)void execute('prepare',selectedPlan)}}>
      <label className="field-label">{tx('editableGrossRate')}<input inputMode="decimal" maxLength={10} disabled={locked} placeholder={editTarget?simpleSavedGrossRate(editTarget)??'30,00':'30,00'}
       value={edit.input.grossRateOverride??''} onChange={e=>update({...edit.input,grossRateOverride:e.target.value||undefined})}/></label>
      <p className="muted-copy">{c.rateHint}</p><h4>{k('deductions')}</h4>
      {edit.input.deductions.map((d,i)=><div key={i} className="pay-deduction">
       <label className="field-label">{k('deductionName')}<input maxLength={80} disabled={locked} placeholder={k('deductionExample')} value={d.name} onChange={e=>update({...edit.input,deductions:edit.input.deductions.map((x,j)=>j===i?{...x,name:e.target.value}:x)})}/></label>
       <label className="field-label">{k('deductionAmount')}<input inputMode="decimal" maxLength={11} disabled={locked} value={d.amount} onChange={e=>update({...edit.input,deductions:edit.input.deductions.map((x,j)=>j===i?{...x,amount:e.target.value}:x)})}/></label>
       {edit.input.deductions.length>1&&<button type="button" className="button button--outline" disabled={locked} onClick={()=>update({...edit.input,deductions:edit.input.deductions.filter((_,j)=>j!==i)})}>{k('remove')}</button>}
      </div>)}
      <button type="button" className="button button--outline" disabled={locked||edit.input.deductions.length>=20} onClick={()=>update({...edit.input,deductions:[...edit.input.deductions,{name:'',amount:''}]})}>+ {k('addDeduction')}</button>
      {editTarget&&(()=>{const pay=simplePayValues(editTarget,edit.input);return pay&&<PayslipAmounts value={{...pay,...pay.values,paidMinutes:editTarget.source.paidMinutes}}/>})()}
      {!validEdit&&<p role="status">{c.completeInputs}</p>}
      <div className="form-actions"><button type="submit" className="button button--primary" disabled={locked||!validEdit}>{phase==='prepare'?c.saving:c.saveDraft}</button>
       <button type="button" className="button button--outline" disabled={locked} onClick={()=>E(undefined)}>{t('common.cancel')}</button></div>
     </form>
    </section>}
    <section className="payroll-flow-panel" tabIndex={-1} ref={draftSection}><h4>{k('drafts')} ({drafts.length})</h4>
     {!drafts.length?<p>{k('noDrafts')}</p>:<>
      <div className="form-actions">
       <button type="button" className="button button--outline" disabled={locked||!draftSelection.length} onClick={()=>requestPublish(draftSelection)}>{c.sendSelected} ({draftSelection.length})</button>
       <button type="button" className="button button--primary" disabled={locked||!ready.length||ready.length>MAX_SIMPLE_PAYSLIPS} onClick={()=>requestPublish(ready.map(x=>x.source.workerKey))}>{c.sendAll} ({ready.length})</button>
      </div>
      {ready.length>MAX_SIMPLE_PAYSLIPS&&<p>{t('canonicalPayslips.batchLimit',{count:MAX_SIMPLE_PAYSLIPS})}</p>}
      <ul className="payroll-flow-list">{drafts.map(target=>{
       const id=target.source.workerKey,calc=target.draft?.calculation;
       const canSend=ready.includes(target);
       return <li key={id}><input type="checkbox" aria-label={name(target)} checked={draftSelection.includes(id)} disabled={locked||!canSend||!draftSelection.includes(id)&&draftSelection.length>=MAX_SIMPLE_PAYSLIPS} onChange={()=>DraftPicked(ids=>toggle(ids,id))}/>
        <button type="button" className="monthly-worker-toggle" disabled={locked} onClick={()=>openEdit([id],true)}>{name(target)}</button>
        <span>{rate(target)} · {calc?k('net')+': '+payslipMoney(calc.netCents):c.incomplete}</span>
        {calc?.deductions.length?<small>{calc.deductions.map(d=>d.name+': '+payslipMoney(d.cents)).join(' · ')}</small>:null}
        <button type="button" className="button button--outline button--small" disabled={locked||!canSend} onClick={()=>requestPublish([id])}>{c.sendOne}</button></li>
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
   </>}
  </>}
  {notice&&<p role="alert">{tx(notice)}</p>}
  {!!result.length&&<div role="status"><p>{result.some(x=>x.status==='saved')?c.saved+': '+result.filter(x=>x.status==='saved').length+' / '+result.length:result.some(x=>x.status==='issued')?tx('result',{sent:result.filter(x=>x.status==='issued').length,count:result.length}):c.noChanges}</p>
   {result.some(x=>x.status!=='issued'&&x.status!=='saved')&&<ul>{result.filter(x=>x.status!=='issued'&&x.status!=='saved').map(x=><li key={x.memberId}>{label(x.memberId)}: {tx('status.'+x.status)}</li>)}</ul>}
  </div>}
 </section>
}
