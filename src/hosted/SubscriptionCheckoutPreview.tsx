import {useEffect,useId,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {formatPln,netFromGross} from '../modules/subscriptions/domain/package-pricing';
import {checkoutCopy} from './subscription-checkout-copy';

import {savedBillingProfile} from './BillingProfileSettings';
import {billingSettingsCopy} from './billing-settings-copy';
import {quoteCopy} from './quote-copy';
import type {BuyerProfile} from '../modules/subscriptions/domain/billing-profile.mjs';
type ProfileState={buyer:BuyerProfile|null;status:'loading'|'ready'|'error'};

export function SubscriptionCheckoutPreview({plan,organizationId,settingsHref,lang,onBack,reviewAction}:{plan:{seats:number;gross:number};organizationId:string;settingsHref:string;lang:string;onBack:()=>void;individual?:boolean;reviewAction?:{label:string;disabled:boolean;run:()=>void}}){
 const c=checkoutCopy(lang),id=useId(),heading=useRef<HTMLHeadingElement>(null);
 const [profile,setProfile]=useState<ProfileState>({buyer:null,status:'loading'});
 const [email,setEmail]=useState(''),[attempt,retry]=useState(0);
 const reviewDialog=useRef<HTMLDialogElement>(null),reviewButton=useRef<HTMLButtonElement>(null),q=quoteCopy(lang);
 const net=netFromGross(plan.gross),b=billingSettingsCopy(lang);
 const total=formatPln(plan.gross,lang),seats=new Intl.NumberFormat(lang).format(plan.seats);
 const detailsHref=settingsHref.split('#')[0]+'#billing-profile';
 const openBillingDetails=()=>{
  reviewDialog.current?.close();
  heading.current?.closest('dialog')?.close();
 };
 useEffect(()=>{heading.current?.focus()},[]);
 useEffect(()=>{
  const ac=new AbortController();
  setProfile({buyer:null,status:'loading'});
  setEmail('');
  void savedBillingProfile(organizationId,ac.signal)
   .then(({profile:buyer})=>{if(!ac.signal.aborted){setProfile({buyer,status:'ready'});setEmail(buyer?.email??'')}})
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
   {inSummary&&email.trim()&&<><dt>{q.emailPreview}</dt><dd>{email.trim()}</dd></>}
  </dl>:<p>{c.missing}</p>)}
  {profile.status!=='loading'&&<Link className="button button--outline" to={detailsHref} onClick={openBillingDetails}>{c.settings}</Link>}
 </section>;

 return <section className="notice-box" aria-labelledby={id}>
  <h4 id={id} ref={heading} tabIndex={-1}>{c.checkout}</h4>
  <p>{q.terms} · {seats} {q.workers} · <strong>{total} {q.gross}</strong></p>
  {buyerDetails()}
  <form className="auth-form" onSubmit={e=>{e.preventDefault();if(profile.status!=='loading')reviewDialog.current?.showModal()}}>
   {profile.buyer&&<label className="field-label">{b.emailOrder}<input type="email" autoComplete="email" value={email} maxLength={254}
    onChange={e=>setEmail(e.target.value)}/></label>}
   <div className="form-actions"><button ref={reviewButton} type="submit" className="button button--primary" disabled={profile.status==='loading'}>{q.col}</button>
    <button type="button" className="button button--outline" onClick={onBack}>{c.close}</button></div>
  </form>
  <dialog ref={reviewDialog} className="timeax-subscription-dialog" aria-labelledby={id+'-summary'}
   onClose={event=>{event.stopPropagation();reviewButton.current?.focus()}} onClick={e=>{if(e.target===e.currentTarget)reviewDialog.current?.close()}}>
   <div className="timeax-subscription-sheet timeax-checkout-summary">
    <header><h4 id={id+'-summary'}>{q.col}</h4><button type="button" className="button button--outline" onClick={()=>reviewDialog.current?.close()}>{q.close}</button></header>
    <dl className="timeax-order-totals">
     <div><dt>{q.terms}</dt><dd>{seats} {q.workers}</dd></div>
     <div><dt>{q.net}</dt><dd>{formatPln(net,lang)}</dd></div>
     <div><dt>{q.vat} 23%</dt><dd>{formatPln(plan.gross-net,lang)}</dd></div>
     <div className="timeax-order-payable"><dt>{c.amountDue} · {q.gross}</dt><dd><strong>{total}</strong></dd></div>
    </dl>
    {buyerDetails(true)}
    <div className="form-actions">
     {reviewAction&&<button type="button" className="button button--primary" disabled={reviewAction.disabled} onClick={reviewAction.run}>{reviewAction.label}</button>}
     <div className="timeax-payment-cta">
      <button disabled type="button" className="button button--outline" aria-describedby={id+'-payment-status'}>{c.pay}</button>
      <span id={id+'-payment-status'} className="muted-copy">{c.paymentUnavailable}</span>
     </div>
    </div>
   </div>
  </dialog>
 </section>;
}
