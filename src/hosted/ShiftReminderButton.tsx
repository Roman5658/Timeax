import {useMemo,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {AlarmClock} from 'lucide-react';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {useMemberNames} from './MemberNames';
import {changed,teamCall,useTeam} from './team-workflow';
import {reminderCopy,shiftReminderAudience,shiftReminderTargets} from './shift-reminder';
import './shift-reminder.css';

type Batch={recipients:string[];operationId:string};
type SendPlan={batches:Batch[];done:number;text:string};
export function ShiftReminderButton({org,memberId}:{org:string;memberId:string}){
 const {t,i18n}=useTranslation(),copy=reminderCopy(i18n.resolvedLanguage??'pl');
 const [open,Open]=useState(false),[mode,Mode]=useState<'sites'|'workers'>('sites'),[selected,Selected]=useState<Set<string>>(()=>new Set()),[search,Search]=useState('');
 const [busy,Busy]=useState(false),[pending,Pending]=useState<SendPlan>(),[sent,Sent]=useState<number>();
 const active=useRef(false);
 const {value,error,refresh}=useTeam(org);
 const {label}=useMemberNames(open?org:undefined);
 const scope=useMemo(()=>shiftReminderAudience(value,org,memberId),[value,org,memberId]);
 const targets=shiftReminderTargets(scope,mode,selected);
 const rows=mode==='sites'?[...(scope?.sites??[])].map(([id,s])=>({id,title:s.name,hint:String(s.workers.size),disabled:!s.workers.size})):
  [...(scope?.workers.keys()??[])].map(id=>({id,title:label(id),hint:'',disabled:false}));
 const filtered=rows.filter(r=>r.title.toLocaleLowerCase(i18n.language).includes(search.trim().toLocaleLowerCase(i18n.language))).sort((a,b)=>a.title.localeCompare(b.title,i18n.language));
 function exit(){if(busy)return;Open(false);Selected(new Set());Search('');Pending(undefined);Sent(undefined)}
 async function send(){
  if(active.current||!scope||error||(!pending&&!targets.length))return;
  const plan=pending??{text:copy.preview,done:0,batches:Array.from({length:Math.ceil(targets.length/100)},(_,i)=>({
   recipients:targets.slice(i*100,i*100+100),operationId:crypto.randomUUID()}))};
  active.current=true;Busy(true);let done=plan.done,index=0;
  try{
   for(const batch of plan.batches){
    await teamCall(org,'message',{siteId:null,...batch,payload:{text:plan.text}});
    done+=batch.recipients.length;index++;
   }
   Sent(done);Pending(undefined);Selected(new Set());
  }catch{Pending({...plan,batches:plan.batches.slice(index),done})}
  finally{active.current=false;Busy(false);changed()}
 }
 return <>
  <button type="button" className="button button--outline shift-reminder-trigger" aria-label={copy.title} title={copy.title} aria-haspopup="dialog"
   onClick={()=>{refresh();Open(true)}}><AlarmClock size={17} aria-hidden="true"/><span>{copy.title}</span></button>
  {open&&<AgencyBookDrawer title={copy.title} closeLabel={t('timecards.close')} centered busy={busy} onClose={exit}>
   <p className="shift-reminder-preview">{copy.preview}</p><p className="muted-copy">{copy.hint}</p>
   {sent!==undefined?<p role="status">{copy.sent.replace('{{count}}',String(sent))}</p>:<>
    {!scope||error?error==='loading'?<p role="status">{t('timecards.checking')}</p>:<p role="status">{copy.unavailable} <button type="button" className="button button--outline" onClick={refresh}>{t('timecards.refresh')}</button></p>:<>
     {!pending&&<><div className="form-actions" role="group" aria-label={copy.title}>
      {(['sites','workers'] as const).map(key=><button key={key} type="button" disabled={busy} aria-pressed={mode===key} className={'button '+(mode===key?'button--primary':'button--outline')} onClick={()=>{Mode(key);Selected(new Set());Search('')}}>{copy[key]}</button>)}
     </div>
     <label className="field-label">{copy.search}<input type="search" value={search} disabled={busy} onChange={e=>Search(e.target.value)}/></label>
     <fieldset className="shift-reminder-choices" disabled={busy}><legend>{copy[mode]}</legend>
      {!filtered.length&&<p>{copy.none}</p>}
      {filtered.map(r=><label key={r.id}><input type="checkbox" checked={selected.has(r.id)} disabled={r.disabled} onChange={e=>{const checked=e.target.checked;Selected(prev=>{const next=new Set(prev);if(checked)next.add(r.id);else next.delete(r.id);return next})}}/><span>{r.title}</span>{r.hint&&<small>{r.hint}</small>}</label>)}
     </fieldset>
     <p role="status">{copy.selected.replace('{{count}}',String(targets.length))}</p></>}
     {pending&&<p role="alert">{copy.failed.replace('{{count}}',String(pending.done))}</p>}
     <button type="button" className="button button--primary" disabled={busy||!!error||!pending&&!targets.length} onClick={()=>void send()}>{pending?copy.retry:copy.send}</button>
    </>}
   </>}
  </AgencyBookDrawer>}
 </>;
}
