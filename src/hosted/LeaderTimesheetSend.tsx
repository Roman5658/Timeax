import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useRef} from 'react';
import {foremanSendDigest,selectForemanSendRows,type ForemanSendInput,type ForemanSendScope} from './foreman-timesheet-selection';
import type {FactoryHoursContext} from './factory-timecards';
import {factoryMonthBounds} from './factory-monthly-report';
import {factoryMonthlyCopy} from './factory-monthly-copy';
import {FactoryProvisionalRows} from './FactoryProvisionalRows';
import {useMemberNames} from './MemberNames';

const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());

export function ForemanScopedTimesheetSend({context,scope,recipient,pending,now,workerName,onSend}:{
 context:FactoryHoursContext;scope:ForemanSendScope;recipient:string;pending:boolean;now:number;workerName:(id:string)=>string;
 onSend:(input:ForemanSendInput,rowsCount:number)=>Promise<void>;
}){
 const {t,i18n}=useTranslation(),tx=(key:string)=>t('factoryHours.'+key),copy=factoryMonthlyCopy(i18n.resolvedLanguage||i18n.language);
 const [confirmed,setConfirmed]=useState(false),[preparing,P]=useState(false),[failed,F]=useState(false);
 const running=useRef(false);
 const selected=selectForemanSendRows(context,scope,now),ready=selected.ready.length,blocked=selected.pending.length;
 const canSend=!pending&&!preparing&&ready>0&&blocked===0;
 const manifest=new Map<string,number>();
 for(const row of selected.rows)manifest.set(row.membership_id,(manifest.get(row.membership_id)??0)+1);
 async function send(){
  if(!canSend||!confirmed||running.current)return;
  running.current=true;P(true);F(false);setConfirmed(false);
  try{
   const expectedDigest=await foremanSendDigest(selected.ready);
   await onSend({...scope,confirmed:true,expectedDigest},ready);
  }catch{F(true)}finally{running.current=false;P(false)}
 }
 return <form className="notice-box auth-form" onSubmit={e=>{e.preventDefault();void send()}}>
  <h3>{tx('sendTitle')} · {recipient}</h3>
  <p>{scope.dateFrom} – {scope.dateTo} · {copy.sendReady}: <strong>{ready}</strong> · {copy.sendPending}: <strong>{blocked}</strong></p>
  {selected.rows.length?<details><summary>{t('monthlyTimesheets.workers')} · {manifest.size}</summary><ul>{[...manifest].map(([id,count])=><li key={id}>{workerName(id)} · {count}</li>)}</ul></details>:<p>{copy.sendEmpty}</p>}
  {ready>0&&<label className="timecards-check"><input type="checkbox" checked={confirmed} disabled={!canSend} onChange={e=>setConfirmed(e.target.checked)}/>{tx('sealConfirm')}</label>}
  <button type="submit" className="button button--primary" disabled={!canSend||!confirmed}>{tx('send')}</button>
  {failed&&<p role="alert">{t('timecards.uncertain')}</p>}
 </form>;
}

export function LeaderTimesheetSend({context,site,busy,onSend,initialMonth}:{context:FactoryHoursContext;site:string;busy:boolean;initialMonth?:string;onSend:(input:{worksiteId:string;agencyId:string;dateFrom:string;dateTo:string;confirmed:true})=>Promise<void>}){
 const {t,i18n}=useTranslation(),tx=(key:string)=>t('factoryHours.'+key),tt=(key:string)=>t('timecards.'+key);
 const copy=factoryMonthlyCopy(i18n.resolvedLanguage||i18n.language||'pl');
 const {label}=useMemberNames(context.organizationId);
 const now=today(),[month,setMonth]=useState(()=>initialMonth&&factoryMonthBounds(initialMonth)&&initialMonth<=now.slice(0,7)?initialMonth:now.slice(0,7)),[agencyChoice,setAgency]=useState(''),[confirmed,setConfirmed]=useState(false);
 const range=factoryMonthBounds(month);
 const [dateFrom,setDateFrom]=useState(range?.from??now),[dateTo,setDateTo]=useState(range&&range.to<=now?range.to:now);
 const agencies=context.agencies.filter(a=>a.worksiteId===site);
 const agency=agencies.some(a=>a.id===agencyChoice)?agencyChoice:agencies.length===1?agencies[0].id:'';
 const valid=!!range&&dateFrom>=range.from&&dateTo<=range.to&&dateFrom<=dateTo&&dateTo<=now;
 const shifts=site&&agency&&valid?context.shifts.filter(s=>s.worksite_id===site&&s.agency_id===agency&&!s.sent&&dateFrom<=s.data.localDate&&s.data.localDate<=dateTo):[];
 const provisional=shifts.filter(s=>s.tentative).map(s=>({id:s.id,date:s.data.localDate,start:s.data.startTime,end:s.data.endTime,worker:label(s.membership_id)}));
 const blocked=shifts.filter(s=>s.tentative||s.state!=='ready').length;
 const canSend=!busy&&!!site&&!!agency&&valid&&shifts.length>0&&blocked===0;
 return <form className="auth-form" onSubmit={e=>{e.preventDefault();if(!canSend||!confirmed)return;setConfirmed(false);void onSend({worksiteId:site,agencyId:agency,dateFrom,dateTo,confirmed:true})}}>
  <h3>{tx('sendTitle')}</h3>
  <label className="field-label">{tx('recipient')}<select value={agency} required disabled={busy||!site} onChange={e=>{setAgency(e.target.value);setConfirmed(false)}}>
    <option value="">{tt('choose')}</option>{agencies.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
  </select></label>
  <label className="field-label">{copy.sendMonth}<input type="month" value={month} required max={now.slice(0,7)} disabled={busy} onChange={e=>{
    const value=e.target.value,bounds=factoryMonthBounds(value);setMonth(value);setDateFrom(bounds?.from??'');setDateTo(bounds?(bounds.to<=now?bounds.to:now):'');setConfirmed(false);
  }}/></label>
  <div className="timecards-pair">
   <label className="field-label">{tt('from')}<input type="date" value={dateFrom} min={range?.from} max={dateTo||now} required disabled={busy||!range} onChange={e=>{setDateFrom(e.target.value);setConfirmed(false)}}/></label>
   <label className="field-label">{tt('to')}<input type="date" value={dateTo} min={dateFrom||range?.from} max={range&&range.to<=now?range.to:now} required disabled={busy||!range} onChange={e=>{setDateTo(e.target.value);setConfirmed(false)}}/></label>
  </div>
  <p>{copy.sendHint}</p>
  {site&&agency&&valid&&<p role="status">{shifts.length?<>{copy.sendReady}: <strong>{shifts.length-blocked}</strong> · {copy.sendPending}: <strong>{blocked}</strong></>:copy.sendEmpty}</p>}
  <FactoryProvisionalRows rows={provisional}/>
  <label className="timecards-check"><input type="checkbox" checked={confirmed} disabled={!canSend} onChange={e=>setConfirmed(e.target.checked)}/>{tx('sealConfirm')}</label>
  <button className="button button--primary button--full" disabled={!canSend||!confirmed}>{tx('send')}</button>
 </form>;
}
