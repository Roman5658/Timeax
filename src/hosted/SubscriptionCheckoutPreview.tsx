import {beginFirstPurchase,cancelUnpaidOrder,discardUnpaidCopy,usePurchaseSummary} from './PayPalPurchase';
import {type PromoPrice} from '../modules/subscriptions/domain/promo-quote';
import {useEffect,useId,useRef,useState} from 'react';
import {formatPln,netFromGross,vatPercent} from '../modules/subscriptions/domain/package-pricing';
import {checkoutCopy} from './subscription-checkout-copy';

import {BillingProfileSettings,savedBillingProfile} from './BillingProfileSettings';
import {billingSettingsCopy} from './billing-settings-copy';
import {subscriptionOrderCopy} from './subscription-order-copy';
import {quoteCopy} from './quote-copy';
import {subscriptionPromoCopy,SubscriptionPromoTotals} from './SubscriptionPromo';
import type {BuyerProfile} from '../modules/subscriptions/domain/billing-profile.mjs';
const renewalLabel={
 pl:'Odnawiaj abonament automatycznie co miesiąc',
 ru:'Продлевать подписку автоматически каждый месяц',
 uk:'Автоматично поновлювати підписку щомісяця',
 en:'Renew automatically each month'
} as const;
type ProfileState={buyer:BuyerProfile|null;revision?:number;status:'loading'|'ready'|'error'};

export function SubscriptionCheckoutPreview({plan,organizationId,kind,lang,onBack,reviewAction,promo,firstPaid,reviewBlocked=false}:{
 plan:{seats:number;gross:number;baseGross?:number;extraSeats?:number;extrasGross?:number};
 organizationId:string;kind:'agency'|'factory';lang:string;onBack?:()=>void;
 promo?:PromoPrice|null;firstPaid?:string;reviewBlocked?:boolean;reviewAction?:{label:string;disabled:boolean;run:()=>void}
}){
 const c=checkoutCopy(lang),order=subscriptionOrderCopy(lang),id=useId();
 const [profile,setProfile]=useState<ProfileState>({buyer:null,status:'loading'});
 const [autoRenew,setAutoRenew]=useState(false);
 const {summary}=usePurchaseSummary(organizationId);
 const [buying,setBuying]=useState(false),[paymentError,setPaymentError]=useState(false),buyLock=useRef(false);
 const [pendingOrder,setPendingOrder]=useState<string|null>(null);
 const discard=discardUnpaidCopy[lang.split('-')[0] as keyof typeof discardUnpaidCopy]??discardUnpaidCopy.en;
 const extras=plan.extraSeats??0;
 const paymentEnabled=(summary?.state==='available'||summary?.state==='expired')&&profile.status==='ready'&&!!profile.buyer&&
  !promo&&!autoRenew&&!reviewAction&&!reviewBlocked&&!buying&&!pendingOrder;
 async function startPayment(){
  if(!paymentEnabled||buyLock.current||!profile.revision)return;
  buyLock.current=true;setBuying(true);setPaymentError(false);
  try{
   const result=await beginFirstPurchase(organizationId,plan.seats-extras,extras,plan.gross,profile.revision,email.trim());
   if(result.state==='redirected')return;
   if(result.state==='replace-required'){setPendingOrder(result.orderId);return;}
   setPaymentError(true);
  }catch{setPaymentError(true);}
  finally{buyLock.current=false;setBuying(false);}
 }
 async function discardOrder(){
  if(!pendingOrder||buyLock.current)return;
  buyLock.current=true;setBuying(true);setPaymentError(false);
  try{
   if(await cancelUnpaidOrder(organizationId,pendingOrder))setPendingOrder(null);
   else setPaymentError(true);
  }catch{setPaymentError(true);}
  finally{buyLock.current=false;setBuying(false);}
 }
 const renewalText=renewalLabel[lang.split('-')[0] as keyof typeof renewalLabel]??renewalLabel.en;
 const [email,setEmail]=useState(''),[attempt,retry]=useState(0);
 const reviewDialog=useRef<HTMLDialogElement>(null),reviewButton=useRef<HTMLButtonElement>(null),q=quoteCopy(lang);
 const net=netFromGross(plan.gross),b=billingSettingsCopy(lang);
 const total=formatPln(plan.gross,lang),seats=new Intl.NumberFormat(lang).format(plan.seats);
 const billingSaved=(buyer:BuyerProfile,revision:number)=>{
  setProfile({buyer,revision,status:'ready'});
  setEmail(buyer.email);
 };
 useEffect(()=>{
  const ac=new AbortController();
  setProfile({buyer:null,status:'loading'});
  setEmail('');
  void savedBillingProfile(organizationId,ac.signal)
   .then(({profile:buyer,revision})=>{if(!ac.signal.aborted){setProfile({buyer,revision,status:'ready'});setEmail(buyer?.email??'')}})
   .catch(()=>{if(!ac.signal.aborted)setProfile({buyer:null,status:'error'})});
  return()=>ac.abort();
 },[organizationId,attempt]);

 const buyerDetails=(inSummary=false)=><section className="timeax-order-buyer" aria-labelledby={id+(inSummary?'-final-buyer':'-buyer')}>
  <h5 id={id+(inSummary?'-final-buyer':'-buyer')}>{c.buyer}</h5>
  {profile.status==='loading'&&<p role="status">{c.loading}</p>}
  {profile.status==='error'&&<div><p role="alert">{c.unavailable}</p>
   <button type="button" className="button button--outline" onClick={()=>retry(n=>n+1)}>{b.retry}</button>
  </div>}
  {profile.status==='ready'&&(profile.buyer?<dl className="timeax-order-details">
   <dt>{c.legal}</dt><dd>{profile.buyer.name}</dd>
   <dt>NIP</dt><dd>{profile.buyer.nip}</dd>
   <dt>{c.address}</dt><dd>{profile.buyer.street}, {profile.buyer.postalCode} {profile.buyer.city}</dd>
   {inSummary&&(email.trim()||profile.buyer.email)&&<><dt>{b.emailOrder}</dt><dd>{email.trim()||profile.buyer.email}</dd></>}
   {inSummary&&email.trim()&&<><dt>{q.emailPreview}</dt><dd>{email.trim()}</dd></>}
  </dl>:<p>{c.missing}</p>)}
  {profile.status!=='loading'&&<BillingProfileSettings organizationId={organizationId} kind={kind}
    dialogButton={c.settings} onSaved={billingSaved}/>}
 </section>;

 return <section className="timeax-order-checkout" aria-label={c.checkout}>
  {onBack&&<p>{q.terms} · {order.upTo.replace('{n}',seats)} · <strong>{total}</strong></p>}
  {buyerDetails()}
  <form className="auth-form" onSubmit={e=>{e.preventDefault();if(profile.status!=='loading'&&!reviewBlocked)reviewDialog.current?.showModal()}}>
   {profile.buyer&&<label className="field-label">{b.emailOrder}<input type="email" autoComplete="email" value={email} maxLength={254}
    onChange={e=>setEmail(e.target.value)}/></label>}
   <div className="form-actions"><button ref={reviewButton} type="submit" className="button button--primary" disabled={profile.status==='loading'||reviewBlocked}>{q.col}</button>
    {onBack&&<button type="button" className="button button--outline" onClick={onBack}>{order.back}</button>}</div>
  </form>
  <dialog ref={reviewDialog} className="timeax-subscription-dialog" aria-labelledby={id+'-summary'}
   onClose={event=>{event.stopPropagation();reviewButton.current?.focus()}} onClick={e=>{if(e.target===e.currentTarget)reviewDialog.current?.close()}}>
   <div className="timeax-subscription-sheet timeax-checkout-summary">
    <header><h4 id={id+'-summary'}>{q.col}</h4><button type="button" className="button button--outline" onClick={()=>reviewDialog.current?.close()}>{q.close}</button></header>
    <dl className="timeax-order-totals">
     <div><dt>{q.terms}</dt><dd>{order.upTo.replace('{n}',seats)}</dd></div>
     {plan.baseGross!==undefined&&<div><dt>{order.base}</dt><dd>{formatPln(plan.baseGross,lang)}</dd></div>}
     {!!plan.extraSeats&&plan.extrasGross!==undefined&&<div><dt>{order.extras} · {plan.extraSeats}</dt><dd>{formatPln(plan.extrasGross,lang)}</dd></div>}
     {promo&&<div><dt>{subscriptionPromoCopy(lang).discount}</dt><dd>{formatPln(plan.gross-promo.regularGross,lang)}</dd></div>}
     <div><dt>{q.net}</dt><dd>{formatPln(net,lang)}</dd></div>
     <div><dt>{q.vat} {vatPercent}%</dt><dd>{formatPln(plan.gross-net,lang)}</dd></div>
     <div className="timeax-order-payable"><dt>{c.amountDue} · {q.gross}</dt><dd><strong>{total}</strong></dd></div>
    </dl>
    {promo&&firstPaid&&<SubscriptionPromoTotals quote={promo} lang={lang} firstPaid={firstPaid} prices/>}
    {buyerDetails(true)}
    <label style={{display:'flex',gap:'0.65rem',alignItems:'flex-start',paddingBlock:'0.6rem'}}>
     <input type="checkbox" checked={autoRenew} onChange={event=>setAutoRenew(event.currentTarget.checked)}/>
     <span>{renewalText}</span>
    </label>
    <div className="form-actions">
     {reviewAction&&<button type="button" className="button button--primary" disabled={reviewAction.disabled} onClick={reviewAction.run}>{reviewAction.label}</button>}
     <div className="timeax-payment-cta">
      <button disabled={!paymentEnabled} type="button" className="button button--outline" onClick={()=>void startPayment()}>{c.pay}</button>
      {pendingOrder&&<button type="button" className="button button--outline" disabled={buying} onClick={()=>void discardOrder()}>{discard}</button>}
      {paymentError&&<p role="alert">{c.unavailable}</p>}
     </div>
    </div>
   </div>
  </dialog>
 </section>;
}
