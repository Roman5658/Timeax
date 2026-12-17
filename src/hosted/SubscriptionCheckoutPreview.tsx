import {useEffect,useId,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {formatPln,type StandardPackage} from '../modules/subscriptions/domain/package-pricing';
import {checkoutCopy} from './subscription-checkout-copy';

type Buyer={name:string;nip:string;address:string};
type ProfileState={buyer:Buyer|null;status:'loading'|'ready'|'error'};
export function previewBuyer(raw:unknown,id:string,kind:'agency'|'factory'):Buyer|null{
 if(!raw||typeof raw!=='object')throw Error('Missing company profile');
 const v=raw as Record<string,unknown>,address=kind==='agency'?v.address:v.businessAddress;
 if(v.organizationId!==id||typeof v.name!=='string'||typeof address!=='string'||
   (v.nip!==null&&typeof v.nip!=='string'))throw Error('Invalid company profile');
 const name=v.name.trim(),place=address.trim(),nip=v.nip;
 return name.length>=2&&place&&typeof nip==='string'&&/^\d{10}$/.test(nip)?{name,nip,address:place}:null;
}
export function SubscriptionCheckoutPreview({plan,organizationId,kind,settingsHref,lang,onBack}:{plan:StandardPackage;organizationId:string;kind:'agency'|'factory';settingsHref:string;lang:string;onBack:()=>void}){
 const c=checkoutCopy(lang),id=useId(),heading=useRef<HTMLHeadingElement>(null);
 const [profile,setProfile]=useState<ProfileState>({buyer:null,status:'loading'});
 const [emailOptIn,setEmailOptIn]=useState(false),[email,setEmail]=useState(''),[reviewed,setReviewed]=useState(false);
 const emailHint=id+'-email-hint';
 useEffect(()=>{heading.current?.focus()},[]);
 useEffect(()=>{
  const ac=new AbortController();
  setProfile({buyer:null,status:'loading'});
  const org=encodeURIComponent(organizationId);
  const url=kind==='agency'?'/api/agency-profile/'+org+'/context':'/api/factory-profile/'+org;
  void fetch(url,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:ac.signal})
   .then(async r=>{if(!r.ok)throw Error('Profile unavailable');return previewBuyer(await r.json(),organizationId,kind)})
   .then(buyer=>{if(!ac.signal.aborted)setProfile({buyer,status:'ready'})})
   .catch(()=>{if(!ac.signal.aborted)setProfile({buyer:null,status:'error'})});
  return()=>ac.abort();
 },[organizationId,kind]);
 return <section className="notice-box" aria-labelledby={id}>
  <h4 id={id} ref={heading} tabIndex={-1}>{c.checkout}: {plan.seats} · {formatPln(plan.gross,lang)} / {lang==='pl'?'mies.':lang==='en'?'mo.':'мес.'} · VAT 23%</h4>
  <p>{c.onlyPreview}</p>
  <h5>{c.buyer}</h5>
  {profile.status==='loading'&&<p role="status">{c.loading}</p>}
  {profile.status==='error'&&<p role="status">{c.unavailable}</p>}
  {profile.status==='ready'&&(profile.buyer?<dl><dt>{c.legal}</dt><dd>{profile.buyer.name}</dd><dt>NIP</dt><dd>{profile.buyer.nip}</dd><dt>{c.address}</dt><dd>{profile.buyer.address}</dd></dl>:<p>{c.missing}</p>)}
  <p>{c.hint} <Link to={settingsHref}>{c.settings}</Link></p>
  <p>{c.seller}</p>
  <form className="auth-form" onSubmit={e=>{e.preventDefault();if(!emailOptIn||email.trim())setReviewed(true)}}>
   <label><input type="checkbox" checked={emailOptIn} onChange={e=>{setEmailOptIn(e.target.checked);if(!e.target.checked)setEmail('');setReviewed(false)}}/> {c.emailChoice}</label>
   {emailOptIn&&<label className="field-label">{c.email}<input type="email" autoComplete="email" value={email} required maxLength={254}
    aria-describedby={emailHint} onChange={e=>{setEmail(e.target.value);setReviewed(false)}}/></label>}
   <p id={emailHint}>{c.emailHint}</p>
   <div className="form-actions"><button type="submit" className="button button--primary">{c.review}</button>
    <button type="button" className="button button--outline" onClick={onBack}>{c.close}</button></div>
  </form>
  {reviewed&&<div><p role="status">{c.validated}</p><button disabled type="button" className="button button--primary">{c.pay}</button></div>}
 </section>;
}
