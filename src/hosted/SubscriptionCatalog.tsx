import type {PromoValidator} from '../modules/subscriptions/domain/promo-quote';
import {useEffect,useId,useRef,useState} from 'react';
import {capacityForExtras,capacityAgainstRoster,extraSeatGross,formatPln,initialSubscriptionQuote,quoteAdditionalSeats,standardPackages,type ActiveSeatPlan,type StandardPackage} from '../modules/subscriptions/domain/package-pricing';
import {SubscriptionCheckoutPreview} from './SubscriptionCheckoutPreview';
import {EnterpriseQuote} from './EnterpriseQuote';
import {checkoutCopy} from './subscription-checkout-copy';
import {billingSettingsCopy} from './billing-settings-copy';
import {subscriptionOrderCopy} from './subscription-order-copy';
import {OrderDisclosure,SubscriptionPromo,SubscriptionPromoTotals,subscriptionPromoCopy,useSubscriptionPromo} from './SubscriptionPromo';
import {warsawBillingDate} from '../modules/subscriptions/domain/billing-preview-dates';
import {quoteCopy} from './quote-copy';

export function SubscriptionCatalog({lang,organizationId,kind,headingId,onClose,validatePromo,used=null,promoCode='',onPromoCode}:{lang:string;organizationId:string;used?:number|null;kind:'agency'|'factory';headingId:string;onClose:()=>void;validatePromo?:PromoValidator;promoCode?:string;onPromoCode?:(code:string)=>void}){
 const c=subscriptionOrderCopy(lang),b=checkoutCopy(lang),q=quoteCopy(lang),p=subscriptionPromoCopy(lang),id=useId();
 const [selection,setSelection]=useState<StandardPackage|null>(null);
 const [count,setCount]=useState(0),[expanded,setExpanded]=useState(false);
 const orderDrafts=useRef(new Map<number,{count:number;expanded:boolean}>());
 const firstPaid=useRef(warsawBillingDate()).current;
 const heading=useRef<HTMLHeadingElement>(null),planButtons=useRef(new Map<number,HTMLButtonElement>()),restorePlan=useRef<number|null>(null);
 const fmt=(gross:number)=>formatPln(gross,lang),seats=new Intl.NumberFormat(lang);
 const label=(n:number)=>c.upTo.replace('{n}',seats.format(n));
 const order=selection&&initialSubscriptionQuote(selection,count);
 const {promo,status:promoStatus,retry}=useSubscriptionPromo({organizationId,baseSeats:selection?.seats??0,extraSeats:count,
  regularGross:order?.gross??0,code:promoCode,validate:validatePromo});
 const pendingPromo=promoStatus!=='idle'&&promoStatus!=='applied';
 const capacity=order&&capacityAgainstRoster(order.seats,used);
 const max=selection?capacityForExtras(selection.seats):0;
 useEffect(()=>{
  if(selection)heading.current?.focus();
  else if(restorePlan.current!==null){planButtons.current.get(restorePlan.current)?.focus();restorePlan.current=null}
 },[selection]);
 return <>
  <header className="timeax-order-header">
   <h2 id={headingId} ref={heading} tabIndex={-1}>{selection?label(selection.seats):c.plans}</h2>
   <div className="timeax-order-controls">
    {selection&&<button type="button" className="button button--outline button--small" onClick={()=>{restorePlan.current=selection.seats;orderDrafts.current.set(selection.seats,{count,expanded});setSelection(null)}}>{c.back}</button>}
    <button type="button" className="button button--outline button--small" onClick={onClose}>{billingSettingsCopy(lang).modalClose}</button>
   </div>
  </header>
  {selection&&order?<div className="timeax-checkout-summary">
   <section className="timeax-seat-box" aria-labelledby={id+'-plan'}>
    <div className="timeax-seat-line">
     <div><span id={id+'-plan'}>{c.base}</span><strong>{fmt(order.baseGross)} / {c.month}</strong></div>
     {max>0&&<button type="button" className="button button--outline button--small" aria-expanded={expanded}
      aria-controls={id+'-extras'} onClick={()=>setExpanded(v=>!v)}>{c.add}{count>0?' · '+count:''}</button>}
    </div>
    {max>0&&<OrderDisclosure id={id+'-extras'} open={expanded}><div className="timeax-seat-picker">
     <label className="field-label">{c.number}<select value={count} onChange={e=>{setCount(Number(e.currentTarget.value))}}>
      <option value={0}>{q.noExtras}</option>
      {Array.from({length:max},(_,i)=>i+1).map(n=><option key={n} value={n}>{n}</option>)}
     </select></label>
     <small>{fmt(extraSeatGross)} {b.extraPrice}</small>
     {count>0&&<button type="button" className="button button--outline button--small" onClick={()=>{setCount(0)}}>{q.clearExtras}</button>}
    </div></OrderDisclosure>}
    {capacity&&<p role="status" className="timeax-seat-count">{capacity.shortfall>0?c.shortfall:c.available}: <strong>{seats.format(capacity.shortfall||capacity.available)}</strong></p>}
    {(expanded||count>0||promo||pendingPromo)&&<dl className="timeax-order-totals" aria-live="polite">
     {(expanded||count>0)&&<div><dt>{c.extras} · {count}</dt><dd>{fmt(order.extrasGross)}</dd></div>}
     {promo&&<div><dt>{p.discount}</dt><dd>{fmt(promo.monthlyGross-order.gross)}</dd></div>}
     <div className="timeax-order-payable"><dt>{promo||pendingPromo?p.first:c.monthly}</dt><dd><strong>{pendingPromo?'—':fmt(promo?.monthlyGross??order.gross)}</strong></dd></div>
     {promo&&<div><dt>{p.renewal}</dt><dd>{fmt(order.gross)} / {c.month}</dd></div>}
    </dl>}
    {validatePromo&&onPromoCode&&<SubscriptionPromo lang={lang} code={promoCode} status={promoStatus}
     onApply={value=>{if(value===promoCode)retry();else onPromoCode(value)}} onClear={()=>onPromoCode('')}/>}
    {promo&&<SubscriptionPromoTotals quote={promo} lang={lang} firstPaid={firstPaid}/>}
   </section>
   <SubscriptionCheckoutPreview key={organizationId+':'+selection.seats} plan={promo?{...order,gross:promo.monthlyGross}:order} promo={promo} firstPaid={firstPaid} reviewBlocked={pendingPromo} organizationId={organizationId}
    kind={kind} lang={lang}/>
  </div>:<>
   <div className="monthly-summary-grid timeax-package-grid">
    {standardPackages.map(plan=>{
     const capacity=capacityForExtras(plan.seats);
     return <div key={plan.seats}>
      <span>{label(plan.seats)}</span>
      <strong>{fmt(plan.gross)} / {c.month}</strong>
      {capacity>0&&<small>{c.limit.replace('{n}',seats.format(capacity))}</small>}
      <button type="button" className="button button--outline button--small" aria-label={b.choose+' · '+label(plan.seats)}
       ref={node=>{if(node)planButtons.current.set(plan.seats,node);else planButtons.current.delete(plan.seats)}}
       onClick={()=>{const draft=orderDrafts.current.get(plan.seats);setCount(draft?.count??0);setExpanded(draft?.expanded??false);setSelection(plan)}}>{b.choose}</button>
     </div>;
    })}
   </div>
   <EnterpriseQuote organizationId={organizationId} kind={kind} lang={lang}/>
  </>}
 </>;
}

// Wire to an authoritative paid subscription before exposing post-purchase changes.
export function ExtraSeatsPreview({lang,active}:{lang:string;active:ActiveSeatPlan|null}){
 const b=checkoutCopy(lang),c=subscriptionOrderCopy(lang),id=useId();
 const remaining=(active&&Number.isInteger(active.extraSeats)&&active.extraSeats>=0)?Math.max(0,capacityForExtras(active.baseSeats)-active.extraSeats):0;
 const [quantity,setQuantity]=useState(0);
 const quote=quoteAdditionalSeats(active,quantity);
 if(!active)return null;
 return <section className="notice-box" aria-labelledby={id}>
  <h4 id={id}>{c.add}</h4>
  {remaining===0?<p>{b.extrasFull}</p>:<>
   <label className="field-label">{c.number}<select value={quantity} onChange={e=>setQuantity(Number(e.target.value))}>
    <option value={0}>{quoteCopy(lang).noExtras}</option>
    {Array.from({length:remaining},(_,n)=><option key={n+1} value={n+1}>{n+1}</option>)}
   </select></label>
   {quote&&<p role="status">{c.monthly}: <strong>{formatPln(quote.recurringGross,lang)}</strong> · {quote.seats}</p>}
  </>}
 </section>;
}
