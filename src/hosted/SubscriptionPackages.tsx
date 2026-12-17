import {useEffect,useId,useState} from 'react';
import {extraSeatGross,formatPln,maxExtraSeats,netFromGross,packageTotal,promotionalGross,standardPackages} from '../modules/subscriptions/domain/package-pricing';
import {hostedSupportEmail} from '../shared/legal/hosted-operator';
import {pricingCopy,promotionCopy,type FreePeriod,type IndividualOffer,type SubscriptionDiscount,type SubscriptionTrial} from './subscription-packages-copy';

export function SubscriptionPackages({organizationId,lang}:{organizationId:string;lang:string}){
 const c=pricingCopy(lang),p=promotionCopy(lang),id=useId(),fmt=(x:number)=>formatPln(x,lang);
 const [discount,setDiscount]=useState<SubscriptionDiscount|null>(null),[trial,setTrial]=useState<SubscriptionTrial|null>(null);
 const [freePeriod,setFreePeriod]=useState<FreePeriod|null>(null);
 const date=new Intl.DateTimeFormat(lang,{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Warsaw'});
 const price=(gross:number)=>discount
  ?<><small>{p.first.replace('{n}',String(discount.paidMonths))} (−{discount.percent}%)</small><br/><strong>{fmt(promotionalGross(gross,discount.percent,0))} / {c.month}</strong><br/><small>{p.then}: {fmt(gross)} / {c.month}</small></>
  :<strong>{fmt(gross)} / {c.month}</strong>;
 const [extras,setExtras]=useState(0),[offer,setOffer]=useState<IndividualOffer|null>(null),[error,setError]=useState(false);
 const seats=new Intl.NumberFormat(lang);
 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/subscription-offer/'+organizationId,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal}).then(async r=>{
   if(r.status===404)return;
   if(!r.ok)throw Error();
   const v=await r.json();
   if(v.organizationId!==organizationId)throw Error();
   if(!controller.signal.aborted){setOffer(v.offer);setDiscount(v.discount??null);setTrial(v.trial??null);setFreePeriod(v.freePeriod??null)}
  }).catch(()=>{if(!controller.signal.aborted)setError(true)});
  return()=>controller.abort();
 },[organizationId]);
 const href='mailto:'+hostedSupportEmail+'?subject='+encodeURIComponent(c.subject)+'&body='+encodeURIComponent(c.fields+'\r\nID Timeax: '+organizationId);
 return <section aria-labelledby={id+'-packages'}>
  <h3 id={id+'-packages'}>{c.title}</h3>
  {trial&&<p><strong>{trial.active?p.ends:p.ended} {date.format(new Date(trial.endsAt))}</strong></p>}
  {freePeriod&&<p><strong>{freePeriod.active?p.freeUntil:p.freeEnded} {date.format(new Date(freePeriod.endsAt))}</strong></p>}
  <p>{p.noCharge}</p>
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
     {price(total.gross)}<br/><small>{c.gross}{!discount&&' · '+fmt(netFromGross(total.gross))+' '+c.net}</small>
    </li>;
   })}
  </ul>
  <section><h4>{c.enterprise}</h4><p>{c.instructions}</p><a className="button button--outline" href={href}>{c.request}</a></section>
  {offer&&<section><h4>{c.quote}</h4><p>{c.upTo} {seats.format(offer.seats)} {c.seats}</p><p>{price(offer.gross)}<br/><small>{c.gross}</small></p><p>{c.notPayable}</p></section>}
  {error&&<p role="status">{c.unavailable}</p>}
 </section>;
}
