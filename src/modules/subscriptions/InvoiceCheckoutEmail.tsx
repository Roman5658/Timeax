import {useId,useRef,useState,type FormEvent} from 'react';
import {useTranslation} from 'react-i18next';
import {companyEmailCopy} from '../../hosted/company-email-copy';

export function InvoiceCheckoutEmail({beginCheckout}:{beginCheckout:(details:{invoiceEmail:string})=>Promise<void>}){
 const {i18n}=useTranslation(),copy=companyEmailCopy(i18n.resolvedLanguage),hint=useId();
 const [email,setEmail]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),submitting=useRef(false);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(submitting.current||!event.currentTarget.reportValidity())return;
  submitting.current=true;setBusy(true);setError('');
  try{await beginCheckout({invoiceEmail:email.trim()});}catch{setError(copy.checkoutError);}
  finally{submitting.current=false;setBusy(false);}
 }
 return <form className="auth-form" onSubmit={submit} aria-busy={busy}>
  <label className="field-label">{copy.invoice}<input name="invoiceEmail" type="email" required maxLength={254}
   autoComplete="section-invoice billing email" aria-describedby={hint} disabled={busy} value={email} onChange={e=>{setEmail(e.target.value);setError('')}}/></label>
  <p id={hint} className="muted-copy">{copy.invoiceHint}</p>
  {error&&<p role="alert">{error}</p>}
  <div><button type="submit" className="button button--primary" disabled={busy}>{copy.pay}</button></div>
 </form>;
}
