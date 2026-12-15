import {emptyBranchAddress,SelfBranchAddressFields} from './SelfBranchAddressFields';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useTranslation} from 'react-i18next';
import {useNavigate} from 'react-router-dom';
import {LegalLink} from '../components/PublicExperience';
import {createWorkingRegistrationClient} from '../modules/auth/registration/contract/registration-client';
import {factoryCall,parseSetupContext} from './factory-enrollment';

import {companyEmailCopy} from './company-email-copy';
const route='/api/timeax/factory/setup',termsVersion='2026-11-27';
const known=['invalid-company-email','invalid-name','invalid-nip','invalid-password','terms-required','password-not-set','try-later','location-address-already-registered','location-invalid-address','location-unavailable','nip-already-registered'];
async function setup(signal:AbortSignal,body?:object){
 const response=await fetch(route,{method:body?'POST':'GET',cache:'no-store',credentials:'same-origin',redirect:'error',signal,
  headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 if(!response.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw Error('service-unavailable');
 const data=await response.json();
 if(!response.ok)throw Error(data.error);
 return data;
}
export function FactorySelfRegistration(){
 const {t}=useTranslation(),navigate=useNavigate(),running=useRef<AbortController|null>(null);
 const [stage,setStage]=useState<'check'|'details'|'reauth'|'error'>('check'),[revision,refresh]=useState(0);
 const [passwordRequired,needPassword]=useState(true),[name,setName]=useState(''),[site,setSite]=useState(''),[nip,setNip]=useState('');
 const [password,setPassword]=useState(''),[terms,setTerms]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const {i18n:contactLanguage}=useTranslation(),contactCopy=companyEmailCopy(contactLanguage.resolvedLanguage);
 const [companyContactRequired,requireCompanyContact]=useState(false),[companyEmail,setCompanyEmail]=useState('');
 const [branchAddress,setBranchAddress]=useState<typeof emptyBranchAddress|null>(null);
 async function finish(id:unknown,signal:AbortSignal){
  const verified=parseSetupContext(await factoryCall('context',undefined,signal));
  const membership=verified.memberships.find(m=>m.kind==='factory'&&m.role==='factory_admin'&&m.organizationId===id);
  if(!membership)throw Error('service-unavailable');
  if(!signal.aborted)navigate('/workspace/'+membership.organizationId,{replace:true});
 }
 useEffect(()=>{
  const request=new AbortController();setStage('check');
  void setup(request.signal).then(result=>{
   if(request.signal.aborted)return;
   if(result?.state==='ready')return finish(result.organizationId,request.signal);
   if(result?.state!=='details-required'||typeof result.passwordRequired!=='boolean')throw Error('service-unavailable');
   needPassword(result.passwordRequired);requireCompanyContact(result.companyContactRequired===true);setStage('details');
  }).catch(e=>{if(!request.signal.aborted)setStage(e.message==='registration-required'?'reauth':'error')});
  return()=>{request.abort();running.current?.abort();running.current=null};
 },[revision,navigate]);
 async function submit(event:FormEvent){
  event.preventDefault();
  if(!terms||running.current)return;
  const request=new AbortController();running.current=request;setBusy(true);setError('');
  try{
   const result=await setup(request.signal,{factoryName:name,siteName:site,nip,termsVersion,...(companyContactRequired?{companyEmail:companyEmail.trim()}:{}),...(branchAddress?{locationAddress:branchAddress}:{}),...(passwordRequired?{password}:{})});
   if(result?.state!=='ready')throw Error('service-unavailable');
   await finish(result.organizationId,request.signal);
  }catch(e){if(!request.signal.aborted){const key=e instanceof Error?e.message:'service-unavailable';
   if(key==='location-address-required'){setBranchAddress(emptyBranchAddress);needPassword(false);}
   else if(key==='registration-required'||key==='valid-session-required')setStage('reauth');
   else {setError(known.includes(key)?key:'service-unavailable');if(!known.includes(key))refresh(n=>n+1);}
  }}finally{if(!request.signal.aborted){setPassword('');setBusy(false)}if(running.current===request)running.current=null;}
 }
 async function verifyEmail(){
  if(running.current)return;
  const request=new AbortController();running.current=request;setBusy(true);
  try{
   const client=createWorkingRegistrationClient(location.origin,fetch.bind(window),'enrollment');
   if(!await client.logout(request.signal))throw Error();
   if(!request.signal.aborted)window.location.assign(window.location.pathname+window.location.search);
  }catch{if(!request.signal.aborted)setError('service-unavailable')}
  finally{if(!request.signal.aborted)setBusy(false);if(running.current===request)running.current=null}
 }
 return <>
  {stage==='check'&&<p role="status">{t('factoryIndependent.checking')}</p>}
  {stage==='error'&&<button type="button" className="button button--outline" onClick={()=>refresh(n=>n+1)}>{t('publicSignup.retry')}</button>}
  {stage==='reauth'&&<div className="auth-form"><p>{t('factoryIndependent.reverify')}</p><button type="button" className="button button--primary" disabled={busy} onClick={()=>void verifyEmail()}>{t('factoryIndependent.verifyEmail')}</button></div>}
  {stage==='details'&&<form className="auth-form" onSubmit={submit} aria-busy={busy}>
   <p>{t('factoryIndependent.privateHint')}</p>
   <label className="field-label">{t('factoryIndependent.name')}<input autoComplete="organization" value={name} onChange={e=>setName(e.target.value)} disabled={busy} required minLength={2} maxLength={120}/></label>
   <label className="field-label">NIP<input inputMode="numeric" value={nip} onChange={e=>{setNip(e.target.value);setBranchAddress(null);setError('');}} disabled={busy} required maxLength={24}/></label>
   <label className="field-label">{t('factoryIndependent.firstSite')}<input value={site} onChange={e=>setSite(e.target.value)} disabled={busy} required minLength={2} maxLength={120}/></label>
   {companyContactRequired&&<><label className="field-label">{contactCopy.company}<input type="email" autoComplete="section-company email" maxLength={254} required disabled={busy} value={companyEmail} onChange={e=>{setCompanyEmail(e.target.value);setError('')}} aria-describedby="signup-company-email-hint"/></label>
    <p id="signup-company-email-hint" className="muted-copy">{contactCopy.companyHint}</p></>}
   {branchAddress&&<SelfBranchAddressFields value={branchAddress} onChange={setBranchAddress} disabled={busy}/>}
   {passwordRequired&&<label className="field-label">{t('auth.password')}<input type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} disabled={busy} required minLength={12} maxLength={72}/></label>}
   <div className="public-legal-links"><LegalLink kind="terms" to={'/terms/'+termsVersion}/><LegalLink kind="privacy" to="/privacy#privacy-access"/></div>
   <label className="public-agreement"><input type="checkbox" required disabled={busy} checked={terms} onChange={e=>setTerms(e.target.checked)}/>{t('hostedLegal.accept')}</label>
   <button className="button button--primary button--full" disabled={busy||!terms}>{t('factoryIndependent.createPrivate')}</button>
  </form>}
  {error&&<p className="registration-error" role="alert">{error==='invalid-company-email'?contactCopy.invalidCompany:t('selfService.'+error)}</p>}
 </>;
}
