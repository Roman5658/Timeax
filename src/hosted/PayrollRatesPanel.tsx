import {loadPayEstimateSettings,savePayEstimateSetting,type PayEstimateSetting} from './pay-estimate-settings';
import {applicableEstimate,warsawEstimateMonth,validEstimateMonth} from './worker-pay-estimate-form';
import {payrollWorkspaceCopy} from './payroll-workspace-copy';
import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {factoryCall,parseSetupContext} from './factory-enrollment';
import {factoryHoursCall,parseFactoryHours} from './factory-timecards';
import {cents,payslipsCall,parsePayslips,type PayContext} from './payslips';
import {MAX_RATE_BATCH,payrollRateRoster,rateSelection,sameRateSelection,type BatchOutcome} from './payroll-simple';

async function roster(c:PayContext,signal?:AbortSignal){
 const setup=parseSetupContext(await factoryCall('context',undefined,signal));
 if(!setup.memberships.some(m=>m.id===c.membershipId&&m.organizationId===c.organizationId&&m.kind==='agency'&&m.role==='agency_admin'))
  throw Error('denied');
 let connected;let connectedUnavailable=false;
 if(setup.connections.some(r=>r.agencyId===c.organizationId&&r.state==='active')){
  try{
   connected=parseFactoryHours(await factoryHoursCall(c.organizationId,'context',undefined,signal),c.organizationId);
   if(connected.role!=='agency_admin'||connected.membershipId!==c.membershipId)throw Error('denied');
  }catch{connected=undefined;connectedUnavailable=true}
 }
 return {sites:payrollRateRoster(c.organizationId,c.membershipId,c.workers,setup,connected),connectedUnavailable};
}
export function PayrollRatesPanel({context:c,busy,label}:{context:PayContext;busy:boolean;label:(id:string)=>string}){
 const {t,i18n}=useTranslation(),words=payrollWorkspaceCopy(i18n.resolvedLanguage??'en'),tx=(s:string,args?:Record<string,unknown>)=>t('canonicalPayslips.'+s,args??{});
 const [audience,Audience]=useState<'selected'|'production'>('selected'),[site,Site]=useState(''),[selected,Selected]=useState<string[]>([]);
 const [rate,Rate]=useState(''),[month,Month]=useState(warsawEstimateMonth),[search,Search]=useState('');
 const [plants,Plants]=useState<Awaited<ReturnType<typeof roster>>>(),[result,Result]=useState<BatchOutcome[]>([]);
 const [pending,Pending]=useState(false),[error,ErrorKey]=useState(''),[basis,Basis]=useState<'gross'|'net'>('gross'),[settings,Settings]=useState<PayEstimateSetting[]>(),[loadFailed,LoadFailed]=useState(false);
 const running=useRef(false), org=c.organizationId;
 useEffect(()=>{
  const stop=new AbortController();
  const reload=()=>{void loadPayEstimateSettings(c.organizationId,stop.signal).then(v=>{if(!stop.signal.aborted){Settings(v);LoadFailed(false)}}).catch(()=>{if(!stop.signal.aborted){Settings(undefined);LoadFailed(true)}})};
  reload(); window.addEventListener('timeax-pay-estimate-settings-changed',reload);
  void roster(c,stop.signal).then(v=>{if(!stop.signal.aborted)Plants(v)}).catch(()=>{});
  return()=>{stop.abort();window.removeEventListener('timeax-pay-estimate-settings-changed',reload)}
 },[c]);
 const all=c.workers.map(w=>w.id);
 const production=plants?.sites.find(v=>v.id===site);
 const choices=audience==='production'?production?.workerIds??[]:selected;
 const addresses=rateSelection(choices,all);
 const amount=cents(rate);
 const valid=addresses!==undefined&&amount!==undefined&&amount>0&&amount<=1000000&&validEstimateMonth(month)&&settings!==undefined;
 const blocked=busy||pending;
 const toggle=(id:string)=>Selected(s=>s.includes(id)?s.filter(x=>x!==id):s.length<MAX_RATE_BATCH?[...s,id]:s);
 async function save(){
  if(running.current||busy||!valid)return;
  running.current=true;Pending(true);Result([]);ErrorKey('');
  try{
   const fresh=parsePayslips(await payslipsCall(org,'context'),org);
   if(fresh.role!=='agency_admin'||fresh.membershipId!==c.membershipId)throw Error('denied');
   const active=fresh.workers.map(w=>w.id);
   const target=rateSelection(addresses??[],active);
   if(!target)throw Error('changed');
   if(audience==='production'){
    const freshRoster=await roster(fresh);
    Plants(freshRoster);
    const freshProduction=freshRoster.sites.find(x=>x.id===site);
    if(!freshProduction||!sameRateSelection(freshProduction.workerIds,target))throw Error('changed');
   }
   const outcomes:BatchOutcome[]=[];
   let stopped=false;
   for(const id of target){
    if(stopped){outcomes.push({id,status:'notAttempted'});continue}
    try{
     const current=applicableEstimate(settings??[],id,month),revision=current?.effectiveMonth===month?current.revision:0;
     await savePayEstimateSetting(org,{workerId:id,effectiveMonth:month,basis,rateCents:amount!,revision,deductions:basis==='gross'?current?.deductions??[]:[]});
     outcomes.push({id,status:'saved'});
    }catch(e){
     const code=(e as Error).message;
     const status=['conflict','invalid','denied'].includes(code)?code as 'conflict'|'invalid'|'denied':code==='login'?'denied':'uncertain';
     outcomes.push({id,status});stopped=status==='denied'||status==='uncertain';
    }
   }
   Result(outcomes);
   window.dispatchEvent(new Event('timeax-pay-estimate-settings-changed'));
  }catch(e){ErrorKey(e instanceof Error&&e.message==='changed'?'rosterChanged':'rateNotVerified')}
  finally{running.current=false;Pending(false)}
 }
 const shown=all.map(id=>({id,label:label(id)})).sort((a,b)=>a.label.localeCompare(b.label)).filter(x=>x.label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
 const ok=result.filter(x=>x.status==='saved'||x.status==='already').length;
 return <section className="notice-box payroll-rate-panel" aria-busy={pending}>
  <p>{words.rateHint}</p>{loadFailed&&<p role="alert">{words.loadFailed}</p>}
  <form className="auth-form" onSubmit={e=>{e.preventDefault();void save()}}>
   <label className="field-label">{tx('rateScope')}<select value={audience} disabled={blocked} onChange={e=>{Audience(e.target.value==='production'?e.target.value:'selected');Result([]);ErrorKey('')}}>
    <option value="selected">{tx('selectedPeople')}</option><option value="production">{tx('wholeProduction')}</option>
   </select></label>
   {audience==='production'?<>
    <label className="field-label">{tx('chooseProduction')}<select value={site} required disabled={blocked} onChange={e=>{Site(e.target.value);Result([]);ErrorKey('')}}>
     <option value="">{tx('choose')}</option>{plants?.sites.map(v=><option value={v.id} key={v.id}>{v.name} ({v.workerIds.length})</option>)}
    </select></label>
    {(!plants||plants.connectedUnavailable)&&<p>{tx('productionMissing')}</p>}
    {production&&<details><summary>{tx('selectedCount',{count:production.workerIds.length})}</summary><ul>{production.workerIds.map(id=><li key={id}>{label(id)}</li>)}</ul></details>}
   </>:<fieldset className="payroll-rate-roster" disabled={blocked}>
    <legend>{tx('selectedCount',{count:selected.length})}</legend>
    <label className="field-label">{tx('searchPeople')}<input value={search} onChange={e=>Search(e.target.value)}/></label>
    <div className="payroll-rate-choices">{shown.map(v=><label className="timecards-check" key={v.id}>
     <input type="checkbox" checked={selected.includes(v.id)} disabled={!selected.includes(v.id)&&selected.length>=MAX_RATE_BATCH} onChange={()=>toggle(v.id)}/><span>{v.label} {(()=>{const r=settings&&applicableEstimate(settings,v.id,month);return r&&<small>{(r.rateCents/100).toFixed(2)} PLN/h {tx(r.basis)}</small>})()}</span>
    </label>)}</div>
    {!shown.length&&<p>{tx('noRateWorkers')}</p>}
    <button type="button" className="button button--outline" disabled={!selected.length} onClick={()=>Selected([])}>{tx('clearPeople')}</button>
   </fieldset>}
   {choices.length>MAX_RATE_BATCH&&<p role="alert">{tx('batchLimit',{count:MAX_RATE_BATCH})}</p>}
   <label className="field-label">{words.effectiveMonth}<input type="month" required value={month} disabled={blocked} onChange={e=>Month(e.target.value)}/></label>
   <label className="field-label">{tx('basis')}<select value={basis} disabled={blocked} onChange={e=>Basis(e.target.value==='net'?'net':'gross')}><option value="gross">{tx('gross')}</option><option value="net">{tx('net')}</option></select></label>
   <label className="field-label">{tx('rate')} (PLN/h)<input inputMode="decimal" required maxLength={10} value={rate} disabled={blocked} onChange={e=>Rate(e.target.value)}/></label>
   <button className="button button--primary" disabled={blocked||!valid}>{words.saveRate}</button>
  </form>
  {error&&<p role="alert">{tx(error)}</p>}
  {!!result.length&&<div role="status"><p>{tx('batchReport',{ok,total:result.length})}</p>
   {result.some(x=>x.status!=='saved'&&x.status!=='already')&&<ul>{result.filter(x=>x.status!=='saved'&&x.status!=='already').map(x=><li key={x.id}>{label(x.id)}: {tx('rateResult.'+x.status)}</li>)}</ul>}
  </div>}
 </section>
}
