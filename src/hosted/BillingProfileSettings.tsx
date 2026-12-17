import {useEffect,useId,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {normalizeBillingProfile,type BuyerProfile} from '../modules/subscriptions/domain/billing-profile.mjs';
import {billingSettingsCopy} from './billing-settings-copy';

const empty:BuyerProfile={name:'',nip:'',street:'',postalCode:'',city:'',email:''};
type Snapshot={organizationId:string;revision:number;profile:BuyerProfile|null};
export async function savedBillingProfile(organizationId:string,signal:AbortSignal,body?:{revision:number;profile:BuyerProfile}):Promise<Snapshot>{
 const r=await fetch('/api/billing-profile/'+encodeURIComponent(organizationId),{signal,credentials:'same-origin',cache:'no-store',redirect:'error',
   ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 if(!r.ok)throw Error(r.status===409?'changed':'error');
 const v=await r.json(),profile=v?.profile===null?null:normalizeBillingProfile(v?.profile);
 if(v?.organizationId!==organizationId||!Number.isInteger(v.revision)||v.revision<0||(v.revision===0?v.profile!==null:profile===null))throw Error('error');
 return {organizationId,revision:v.revision,profile};
}
export function BillingProfileSettings({organizationId}:{organizationId:string}){
 const {i18n}=useTranslation(),c=billingSettingsCopy((i18n.resolvedLanguage??i18n.language??'pl').split('-')[0]),id=useId();
 const [snap,setSnap]=useState<Snapshot>(),[draft,setDraft]=useState<BuyerProfile>(empty);
 const [status,setStatus]=useState('loading'),[attempt,reload]=useState(0);
 const saveAC=useRef<AbortController|null>(null);
 useEffect(()=>{
  const ac=new AbortController();setSnap(undefined);setDraft(empty);setStatus('loading');
  void savedBillingProfile(organizationId,ac.signal).then(p=>{if(!ac.signal.aborted){setSnap(p);setDraft(p.profile??empty);setStatus('')}})
   .catch(()=>{if(!ac.signal.aborted)setStatus('error')});
  return()=>{ac.abort();saveAC.current?.abort();saveAC.current=null};
 },[organizationId,attempt]);
 async function save(){
  if(!snap||saveAC.current||status==='changed')return;
  const profile=normalizeBillingProfile(draft);
  if(!profile){setStatus('invalid');return}
  const ac=new AbortController();saveAC.current=ac;setStatus('saving');
  try{const p=await savedBillingProfile(organizationId,ac.signal,{revision:snap.revision,profile});if(!ac.signal.aborted){
   setSnap(p);setDraft(p.profile??empty);setStatus('saved');
  }}catch(e){if(!ac.signal.aborted)setStatus(e instanceof Error&&e.message==='changed'?'changed':'error')}
  finally{if(saveAC.current===ac)saveAC.current=null}
 }
 return <section className="dashboard-panel" aria-labelledby={id}>
  <h2 id={id}>{c.title}</h2><p>{c.hint}</p>
  {status==='loading'&&<p role="status">{c.loading}</p>}
  {status==='saved'&&<p role="status">{c.saved}</p>}
  {status==='invalid'&&<p role="alert">{c.invalid}</p>}
  {status==='error'&&<p role="alert">{c.error}</p>}
  {status==='changed'&&<p role="alert">{c.changed}</p>}
  {(!snap&&status==='error'||status==='changed')&&<button type="button" className="button button--outline" onClick={()=>reload(v=>v+1)}>{c.retry}</button>}
  {snap&&<form className="auth-form" onSubmit={e=>{e.preventDefault();void save()}}>
   <fieldset disabled={status==='saving'||status==='changed'}>
    {([
     ['name',c.legal,180,'organization','text','text'],
     ['nip','NIP',16,'off','text','numeric'],
     ['street',c.street,180,'street-address','text','text'],
     ['postalCode',c.postal,6,'postal-code','text','numeric'],
     ['city',c.city,100,'address-level2','text','text'],
     ['email',c.email,254,'email','email','email'],
    ] as const).map(([field,label,maxLength,autoComplete,type,inputMode])=><label key={field} className="field-label">{label}
     <input {...{type,inputMode,autoComplete,maxLength}} value={draft[field]} required={field!=='email'}
      onChange={e=>{setDraft(v=>({...v,[field]:e.target.value}));setStatus('')}}/>
    </label>)}
    <p>{c.country}</p>
    <button className="button button--primary" type="submit">{c.save}</button>
   </fieldset>
  </form>}
 </section>;
}
