import {useEffect,useId,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {formatPln,netFromGross} from '../modules/subscriptions/domain/package-pricing';
import {checkoutCopy} from './subscription-checkout-copy';

import {savedBillingProfile} from './BillingProfileSettings';
import {billingSettingsCopy} from './billing-settings-copy';
import {quoteCopy} from './quote-copy';
import type {BuyerProfile} from '../modules/subscriptions/domain/billing-profile.mjs';
type ProfileState={buyer:BuyerProfile|null;status:'loading'|'ready'|'error'};
export function SubscriptionCheckoutPreview({plan,organizationId,settingsHref,lang,onBack,individual=false,reviewAction}:{plan:{seats:number;gross:number};organizationId:string;settingsHref:string;lang:string;onBack:()=>void;individual?:boolean;reviewAction?:{label:string;disabled:boolean;run:()=>void}}){
 const c=checkoutCopy(lang),id=useId(),heading=useRef<HTMLHeadingElement>(null);
 const [profile,setProfile]=useState<ProfileState>({buyer:null,status:'loading'});
 const [email,setEmail]=useState('');
 const reviewDialog=useRef<HTMLDialogElement>(null),reviewButton=useRef<HTMLButtonElement>(null),q=quoteCopy(lang);
 const net=netFromGross(plan.gross);
 const b=billingSettingsCopy(lang);
 const emailHint=id+'-email-hint';
 useEffect(()=>{heading.current?.focus()},[]);
 useEffect(()=>{
  const ac=new AbortController();
  setProfile({buyer:null,status:'loading'});
  void savedBillingProfile(organizationId,ac.signal)
   .then(({profile:buyer})=>{if(!ac.signal.aborted){setProfile({buyer,status:'ready'});setEmail(buyer?.email??'')}})
   .catch(()=>{if(!ac.signal.aborted)setProfile({buyer:null,status:'error'})});
  return()=>ac.abort();
 },[organizationId]);
 return <section className="notice-box" aria-labelledby={id}>
  <h4 id={id} ref={heading} tabIndex={-1}>{c.checkout}: {plan.seats} · {formatPln(plan.gross,lang)} / {lang==='pl'?'mies.':lang==='en'?'mo.':'мес.'} · VAT 23%</h4>
  <p>{c.onlyPreview}</p>
  <h5>{c.buyer}</h5>
  {profile.status==='loading'&&<p role="status">{c.loading}</p>}
  {profile.status==='error'&&<p role="status">{c.unavailable}</p>}
  {profile.status==='ready'&&(profile.buyer?<dl><dt>{c.legal}</dt><dd>{profile.buyer.name}</dd><dt>NIP</dt><dd>{profile.buyer.nip}</dd><dt>{c.address}</dt><dd>{[profile.buyer.street,profile.buyer.postalCode+' '+profile.buyer.city,b.country].join(', ')}</dd></dl>:<p>{c.missing}</p>)}
  <p>{c.hint} <Link to={settingsHref} onClick={e=>e.currentTarget.closest('dialog')?.close()}>{c.settings}</Link></p>
  <p>{c.seller}</p>
  <form className="auth-form" onSubmit={e=>{e.preventDefault();reviewDialog.current?.showModal()}}>
   <label className="field-label">{b.emailOrder}<input type="email" autoComplete="email" value={email} maxLength={254}
    disabled={profile.status==='loading'} aria-describedby={emailHint} onChange={e=>setEmail(e.target.value)}/></label>
   <p id={emailHint}>{b.noEmail}</p>
   <div className="form-actions"><button ref={reviewButton} type="submit" className="button button--primary">{q.col}</button>
    <button type="button" className="button button--outline" onClick={onBack}>{c.close}</button></div>
  </form>
  <dialog ref={reviewDialog} className="timeax-subscription-dialog" aria-labelledby={id+'-summary'}
   onClose={event=>{event.stopPropagation();reviewButton.current?.focus()}} onClick={e=>{if(e.target===e.currentTarget)reviewDialog.current?.close()}}>
   <div className="timeax-subscription-sheet">
    <header><h4 id={id+'-summary'}>{q.col}</h4><button type="button" className="button button--outline" onClick={()=>reviewDialog.current?.close()}>{q.close}</button></header>
    <dl><dt>{q.terms}</dt><dd>{plan.seats} · {q.workers}</dd>
     <dt>{q.net}</dt><dd>{formatPln(net,lang)}</dd><dt>{q.vat} 23%</dt><dd>{formatPln(plan.gross-net,lang)}</dd>
     <dt>{q.gross}</dt><dd><strong>{formatPln(plan.gross,lang)}</strong></dd></dl>
    {!individual&&<p>{q.notAdded}</p>}
    {profile.buyer?<p>{c.buyer}: {profile.buyer.name}, NIP {profile.buyer.nip}, {profile.buyer.street}, {profile.buyer.postalCode} {profile.buyer.city}</p>:<p>{c.missing}</p>}
    {email.trim()&&<p>{q.emailPreview}: {email.trim()}</p>}
    <p>{c.onlyPreview}</p>{reviewAction&&<button type="button" className="button button--primary" disabled={reviewAction.disabled} onClick={reviewAction.run}>{reviewAction.label}</button>}<button disabled type="button" className="button button--primary">{q.proceed}</button>
   </div>
  </dialog>
 </section>;
}
