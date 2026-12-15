import {useId,useRef,useState,type FormEvent} from 'react';
import {useTranslation} from 'react-i18next';
import {companyEmailCopy} from '../../hosted/company-email-copy';

export type InvoiceEmailChoice={sendInvoiceEmail:false}|{sendInvoiceEmail:true;invoiceEmail:string};

export function InvoiceCheckoutEmail({beginCheckout}:{beginCheckout:(details:InvoiceEmailChoice)=>Promise<void>}){
 const {i18n}=useTranslation(),copy=companyEmailCopy(i18n.resolvedLanguage),hint=useId();
 const [includeInvoiceEmail,setIncludeInvoiceEmail]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false),submitting=useRef(false);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(submitting.current||!event.currentTarget.reportValidity())return;
  const invoiceEmail=includeInvoiceEmail?String(new FormData(event.currentTarget).get('invoiceEmail')??'').trim():'';
  if(includeInvoiceEmail&&!invoiceEmail){setError(copy.invalidInvoice);return;}
  submitting.current=true;setBusy(true);setError('');
  try{await beginCheckout(includeInvoiceEmail?{sendInvoiceEmail:true,invoiceEmail}:{sendInvoiceEmail:false});}catch{setError(copy.checkoutError);}
  finally{submitting.current=false;setBusy(false);}
 }
 return <form className="auth-form" onSubmit={submit} aria-busy={busy}>
  <label className="public-agreement"><input type="checkbox" name="sendInvoiceEmail" checked={includeInvoiceEmail} disabled={busy}
   onChange={event=>{setIncludeInvoiceEmail(event.target.checked);setError('')}}/>{copy.invoiceChoice}</label>
  {includeInvoiceEmail&&<>
   <label className="field-label">{copy.invoice}<input name="invoiceEmail" type="email" required maxLength={254}
    autoComplete="section-invoice billing email" aria-describedby={hint} disabled={busy} onChange={()=>setError('')}/></label>
   <p id={hint} className="muted-copy">{copy.invoiceHint}</p>
  </>}
  {error&&<p role="alert">{error}</p>}
  <div><button type="submit" className="button button--primary" disabled={busy}>{copy.pay}</button></div>
 </form>;
}
