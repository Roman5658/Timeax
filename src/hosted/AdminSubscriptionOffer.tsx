import {useState,type FormEvent} from 'react';
import {formatPln,parseGross} from '../modules/subscriptions/domain/package-pricing';
import {pricingCopy,promotionCopy,type IndividualOffer,type SubscriptionDiscount} from './subscription-packages-copy';

type Result={organizationId:string;revision:number;offer:IndividualOffer|null;discount:SubscriptionDiscount|null;discountRevision:number};
export function AdminSubscriptionOffer({id,name,lang,request,disabled}:{id:string;name:string;lang:string;request:(body:object)=>Promise<Result>;disabled:boolean}){
 const c=pricingCopy(lang),p=promotionCopy(lang);
 const [snapshot,setSnapshot]=useState<Result>(),[gross,setGross]=useState(''),[percent,setPercent]=useState(''),[seats,setSeats]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 const discount=/^[1-9]\d?$/.test(percent)?Number(percent):0;
 const cents=parseGross(gross),limit=/^[1-9]\d{0,6}$/.test(seats)?Number(seats):0;
 async function apply(action:'read'|'save'|'withdraw'|'discount-save'|'discount-withdraw'){
  if(busy||disabled)return;
  if(action!=='read'&&!snapshot)return;
  if(action==='save'&&(cents===null||limit<1||limit>1000000))return;
  if(action==='discount-save'&&discount===0)return;
  setBusy(true);setStatus('');
  try{
   const v=await request({action:'subscription-offer-'+action,id,...(action==='save'?{gross:cents,seats:limit}:{}),...(action==='discount-save'?{percent:discount}:{}),...(action==='read'?{}:{revision:action.startsWith('discount-')?snapshot?.discountRevision:snapshot?.revision})});
   if(v.organizationId!==id)throw Error();
   setSnapshot(v);setGross(v.offer?(v.offer.gross/100).toFixed(2):'');setSeats(v.offer?String(v.offer.seats):'');setPercent(v.discount?String(v.discount.percent):'');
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
  {snapshot&&<form onSubmit={e=>{e.preventDefault();void apply('discount-save')}}>
   <h3>{p.title}</h3>
   {snapshot.discount&&<p>{snapshot.discount.percent}% · {p.first}</p>}
   <label className="field-label">{p.percent}<input inputMode="numeric" maxLength={2} value={percent}
    onChange={e=>setPercent(e.target.value)} required/></label>
   <button type="submit" className="button button--primary" disabled={busy||disabled||discount===0}>{p.save}</button>
   {snapshot.discount&&<button type="button" className="button button--outline" disabled={busy||disabled} onClick={()=>void apply('discount-withdraw')}>{p.remove}</button>}
  </form>}
  {status&&<p role="status">{status}</p>}
 </div>;
}
