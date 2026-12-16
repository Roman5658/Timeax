import {useEffect,useId,useState} from 'react';
import {extraSeatGross,formatPln,maxExtraSeats,netFromGross,packageTotal,standardPackages} from '../modules/subscriptions/domain/package-pricing';
import {hostedSupportEmail} from '../shared/legal/hosted-operator';
import {pricingCopy,type IndividualOffer} from './subscription-packages-copy';

export function SubscriptionPackages({organizationId,lang}:{organizationId:string;lang:string}){
 const c=pricingCopy(lang),id=useId(),fmt=(x:number)=>formatPln(x,lang);
 const [extras,setExtras]=useState(0),[offer,setOffer]=useState<IndividualOffer|null>(null),[error,setError]=useState(false);
 const seats=new Intl.NumberFormat(lang);
 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/subscription-offer/'+organizationId,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal}).then(async r=>{
   if(r.status===404)return;
   if(!r.ok)throw Error();
   const v=await r.json();
   if(v.organizationId!==organizationId)throw Error();
   if(!controller.signal.aborted)setOffer(v.offer);
  }).catch(()=>{if(!controller.signal.aborted)setError(true)});
  return()=>controller.abort();
 },[organizationId]);
 const href='mailto:'+hostedSupportEmail+'?subject='+encodeURIComponent(c.subject)+'&body='+encodeURIComponent(c.fields+'\r\nID Timeax: '+organizationId);
 return <section aria-labelledby={id+'-packages'}>
  <h3 id={id+'-packages'}>{c.title}</h3>
  <label className="field-label">{c.extras} · {fmt(extraSeatGross)} {c.gross} {c.perSeat}
   <select value={extras} onChange={e=>setExtras(Number(e.target.value))}>
    {Array.from({length:maxExtraSeats+1},(_,n)=><option key={n} value={n}>{n}</option>)}
   </select>
  </label>
  <p>{c.next}</p>
  <ul className="monthly-summary-grid" aria-live="polite">
   {standardPackages.map(plan=>{
    const total=packageTotal(plan,extras);
    return <li key={plan.seats}>
     <span>{c.upTo} {seats.format(plan.seats)} {c.seats}{extras>0?' + '+extras:''}</span><br/>
     <strong>{fmt(total.gross)} / {c.month}</strong><br/><small>{c.gross} · {fmt(netFromGross(total.gross))} {c.net}</small>
    </li>;
   })}
  </ul>
  <section><h4>{c.enterprise}</h4><p>{c.instructions}</p><a className="button button--outline" href={href}>{c.request}</a></section>
  {offer&&<section><h4>{c.quote}</h4><p>{c.upTo} {seats.format(offer.seats)} {c.seats} · <strong>{fmt(offer.gross)} {c.gross} / {c.month}</strong></p><p>{c.notPayable}</p></section>}
  {error&&<p role="status">{c.unavailable}</p>}
 </section>;
}
