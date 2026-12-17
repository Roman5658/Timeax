import {useState,type FormEvent} from 'react';
import {formatPln,parseGross} from '../modules/subscriptions/domain/package-pricing';
import {pricingCopy,promotionCopy,type IndividualOffer,type FreePeriod} from './subscription-packages-copy';

type Result={organizationId:string;revision:number;offer:IndividualOffer|null;freePeriod:FreePeriod|null;freeRevision:number};
export function AdminSubscriptionOffer({id,name,lang,request,disabled}:{id:string;name:string;lang:string;request:(body:object)=>Promise<Result>;disabled:boolean}){
 const c=pricingCopy(lang),p=promotionCopy(lang);
 const [snapshot,setSnapshot]=useState<Result>(),[gross,setGross]=useState(''),[days,setDays]=useState(''),[seats,setSeats]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 const duration=/^[1-9]\d{0,2}$/.test(days)?Number(days):0;
 const date=new Intl.DateTimeFormat(lang,{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Warsaw'});
 const cents=parseGross(gross),limit=/^[1-9]\d{0,6}$/.test(seats)?Number(seats):0;
 async function apply(action:'read'|'save'|'withdraw'|'free-grant'){
  if(busy||disabled)return;
  if(action!=='read'&&!snapshot)return;
  if(action==='save'&&(cents===null||limit<1||limit>1000000))return;
  if(action==='free-grant'&&(duration<1||duration>365))return;
  setBusy(true);setStatus('');
  try{
   const v=await request({action:'subscription-offer-'+action,id,...(action==='save'?{gross:cents,seats:limit}:{}),...(action==='free-grant'?{days:duration}:{}),...(action==='read'?{}:{revision:action==='free-grant'?snapshot?.freeRevision:snapshot?.revision})});
   if(v.organizationId!==id)throw Error();
   setSnapshot(v);setGross(v.offer?(v.offer.gross/100).toFixed(2):'');setSeats(v.offer?String(v.offer.seats):'');if(action==='free-grant')setDays('');
   if(action!=='read')setStatus(c.done);
  }catch{setSnapshot(undefined);setStatus(c.failed)}finally{setBusy(false)}
 }
 function save(e:FormEvent){e.preventDefault();void apply('save')}
 return <div className="owner-panel__leaf">
  <button type="button" disabled={busy||disabled} className="button button--outline" onClick={()=>void apply('read')}>{c.load}</button>
  {snapshot&&<form onSubmit={save} className="billing-form">
   <h3>{c.admin}: {name}</h3>
   <p>{c.target}: <code>{id}</code></p>
   <p>{c.notPayable}</p>
   {snapshot.offer&&<p><strong>{formatPln(snapshot.offer.gross,lang)} / {c.month}</strong> · {snapshot.offer.seats} {c.seats}</p>}
   <label className="field-label">{c.price}<input inputMode="decimal" maxLength={11} value={gross} onChange={e=>setGross(e.target.value)} required/></label>
   <label className="field-label">{c.limit}<input inputMode="numeric" maxLength={7} value={seats} onChange={e=>setSeats(e.target.value)} required/></label>
   <button type="submit" className="button button--primary" disabled={busy||disabled||cents===null||limit<1||limit>1000000}>{c.save}</button>
   {snapshot.offer&&<button type="button" className="button button--outline" disabled={busy||disabled} onClick={()=>void apply('withdraw')}>{c.remove}</button>}
  </form>}
  {snapshot&&<form className="billing-form" onSubmit={e=>{e.preventDefault();void apply('free-grant')}}>
   <h3>{p.freeTitle}</h3>
   <p>{p.freeHint}</p>
   {snapshot.freePeriod&&<p>{snapshot.freePeriod.active?p.freeUntil:p.freeEnded} {date.format(new Date(snapshot.freePeriod.endsAt))}</p>}
   <label className="field-label">{p.days}<input inputMode="numeric" maxLength={3} value={days}
    onChange={e=>setDays(e.target.value)} required/></label>
   <button type="submit" className="button button--primary" disabled={busy||disabled||duration<1||duration>365}>{p.grant}</button>
  </form>}
  {status&&<p role="status">{status}</p>}
 </div>;
}
