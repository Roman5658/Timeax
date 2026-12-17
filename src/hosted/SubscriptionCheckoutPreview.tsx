import {useEffect,useId,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {formatPln,type StandardPackage} from '../modules/subscriptions/domain/package-pricing';
import {checkoutCopy} from './subscription-checkout-copy';

import {savedBillingProfile} from './BillingProfileSettings';
import {billingSettingsCopy} from './billing-settings-copy';
import type {BuyerProfile} from '../modules/subscriptions/domain/billing-profile.mjs';
type ProfileState={buyer:BuyerProfile|null;status:'loading'|'ready'|'error'};
export function SubscriptionCheckoutPreview({plan,organizationId,settingsHref,lang,onBack}:{plan:StandardPackage;organizationId:string;settingsHref:string;lang:string;onBack:()=>void}){
 const c=checkoutCopy(lang),id=useId(),heading=useRef<HTMLHeadingElement>(null);
 const [profile,setProfile]=useState<ProfileState>({buyer:null,status:'loading'});
 const [email,setEmail]=useState(''),[reviewed,setReviewed]=useState(false);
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
  <p>{c.hint} <Link to={settingsHref}>{c.settings}</Link></p>
  <p>{c.seller}</p>
  <form className="auth-form" onSubmit={e=>{e.preventDefault();setReviewed(true)}}>
   <label className="field-label">{b.emailOrder}<input type="email" autoComplete="email" value={email} maxLength={254}
    disabled={profile.status==='loading'} aria-describedby={emailHint} onChange={e=>{setEmail(e.target.value);setReviewed(false)}}/></label>
   <p id={emailHint}>{b.noEmail}</p>
   <div className="form-actions"><button type="submit" className="button button--primary">{c.review}</button>
    <button type="button" className="button button--outline" onClick={onBack}>{c.close}</button></div>
  </form>
  {reviewed&&<div><p role="status">{c.validated}</p><button disabled type="button" className="button button--primary">{c.pay}</button></div>}
 </section>;
}

