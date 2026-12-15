import {useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {useTranslation} from 'react-i18next';
import {companyEmailCopy} from './company-email-copy';
export function CompanyContact({organizationId}:{organizationId:string}){
 const {i18n}=useTranslation(),c=companyEmailCopy(i18n.resolvedLanguage),hint=useId();
 const path='/api/company-contact/'+organizationId;
 const [saved,setSaved]=useState<string|null|undefined>(undefined),[draft,setDraft]=useState(''),[status,setStatus]=useState<'idle'|'saving'|'saved'|'error'>('idle');
 const current=useRef<AbortController|null>(null);
 async function request(signal:AbortSignal,email?:string){
  const r=await fetch(path,{signal,credentials:'same-origin',cache:'no-store',redirect:'error',...(email===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({companyEmail:email})})});
  if(!r.ok)throw Error();
  const data=await r.json();
  if(data.organizationId!==organizationId||(data.companyEmail!==null&&typeof data.companyEmail!=='string'))throw Error();
  return data.companyEmail as string|null;
 }
 useEffect(()=>{
  const ac=new AbortController();setSaved(undefined);
  void request(ac.signal).then(email=>{if(!ac.signal.aborted){setSaved(email);setDraft(email??'')}}).catch(()=>{});
  return()=>{ac.abort();current.current?.abort();current.current=null;};
  // This route is scoped to the exact cabinet and must be reloaded when it changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[organizationId]);
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(current.current)return;
  const email=draft.trim();if(!email||email===saved)return;
  const ac=new AbortController();current.current=ac;setStatus('saving');
  try{const value=await request(ac.signal,email);if(!ac.signal.aborted){setSaved(value);setDraft(value??'');setStatus('saved');}}
  catch{if(!ac.signal.aborted)setStatus('error');}finally{if(current.current===ac)current.current=null}
 }
 if(saved===undefined)return null;
 return <section className="dashboard-panel agency-profile-panel">
  <h2>{c.company}</h2><dl className="agency-profile-fields"><div><dt>{c.company}</dt><dd>{saved??c.missing}</dd></div></dl>
  <form className="auth-form" onSubmit={save}><label className="field-label">{c.company}
   <input type="email" autoComplete="section-company email" value={draft} aria-describedby={hint} maxLength={254} required disabled={status==='saving'} onChange={e=>{setDraft(e.target.value);setStatus('idle')}}/>
  </label><p className="muted-copy" id={hint}>{c.companyHint}</p>
   <div><button className="button button--outline" disabled={status==='saving'||!draft.trim()||draft.trim()===saved}>{c.save}</button></div>
   {status==='error'&&<p role="alert">{c.saveError}</p>}{status==='saved'&&<p role="status">{c.saved}</p>}
  </form>
 </section>;
}
