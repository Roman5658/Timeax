import {useEffect,useId,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useLocation} from 'react-router-dom';
import {normalizeBillingProfile,type BuyerProfile} from '../modules/subscriptions/domain/billing-profile.mjs';
import {billingSettingsCopy} from './billing-settings-copy';
import {billingProfileSuggestions,emptyBuyerProfile} from '../modules/subscriptions/domain/billing-profile-suggestions.mjs';
import './subscription-dialog.css';

type CabinetKind='agency'|'factory';
export const BILLING_PROFILE_SAVED_EVENT='timeax:billing-profile-saved';
type Snapshot={organizationId:string;revision:number;profile:BuyerProfile|null};
export async function savedBillingProfile(organizationId:string,signal:AbortSignal,body?:{revision:number;profile:BuyerProfile}):Promise<Snapshot>{
 const r=await fetch('/api/billing-profile/'+encodeURIComponent(organizationId),{signal,credentials:'same-origin',cache:'no-store',redirect:'error',
   ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 if(!r.ok)throw Error(r.status===409?'changed':'error');
 const v=await r.json(),profile=v?.profile===null?null:normalizeBillingProfile(v?.profile);
 if(v?.organizationId!==organizationId||!Number.isInteger(v.revision)||v.revision<0||(v.revision===0?v.profile!==null:profile===null))throw Error('error');
 return {organizationId,revision:v.revision,profile};
}
// Read only the current workspace’s owner-authorized profile, never a linked worksite.
export async function suggestedBillingProfile(organizationId:string,kind:CabinetKind,signal:AbortSignal):Promise<BuyerProfile|null>{
 const org=encodeURIComponent(organizationId);
 const url=kind==='agency'?'/api/agency-profile/'+org+'/context':'/api/factory-profile/'+org;
 try{
  const request=AbortSignal.any([signal,AbortSignal.timeout(6000)]);
  const r=await fetch(url,{signal:request,credentials:'same-origin',cache:'no-store',redirect:'error'});
  return r.ok?billingProfileSuggestions(await r.json(),organizationId,kind):null;
 }catch{return null}
}

export function BillingProfileSettings({organizationId,kind='agency',dialogButton,onSaved}:{
 organizationId:string;kind?:CabinetKind;dialogButton?:string;onSaved?:(profile:BuyerProfile,revision:number)=>void
}){
 const {i18n}=useTranslation(),c=billingSettingsCopy((i18n.resolvedLanguage??i18n.language??'pl').split('-')[0]),id=useId();
 const route=useLocation();
 const [snap,setSnap]=useState<Snapshot>(),[draft,setDraft]=useState<BuyerProfile>(emptyBuyerProfile);
 const [status,setStatus]=useState<'loading'|'ready'|'saving'|'invalid'|'error'|'changed'>('loading');
 const [attempt,reload]=useState(0),[opened,setOpened]=useState(false),[saved,setSaved]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null);
 const saveAC=useRef<AbortController|null>(null),touched=useRef(new Set<keyof BuyerProfile>());
 function open(){
  const el=dialog.current;
  if(!el||el.open)return;
  setSnap(undefined);setStatus('loading');setOpened(true);setSaved(false);el.showModal();
 }
 useEffect(()=>{
  if(dialogButton===undefined&&route.hash==='#billing-profile')open();
 },[dialogButton,route.hash,route.key]);
 useEffect(()=>{
  if(!opened)return;
  const ac=new AbortController();touched.current.clear();
  setSnap(undefined);setDraft(emptyBuyerProfile());setStatus('loading');
  void savedBillingProfile(organizationId,ac.signal).then(p=>{
   if(ac.signal.aborted)return;
   setSnap(p);setDraft(p.profile??emptyBuyerProfile());setStatus('ready');
   if(p.profile)return;
   void suggestedBillingProfile(organizationId,kind,ac.signal).then(suggestion=>{
    if(!suggestion||ac.signal.aborted)return;
    setDraft(current=>{
     const updated={...current};
     for(const key of Object.keys(suggestion) as (keyof BuyerProfile)[]){
      if(!touched.current.has(key)&&!current[key])updated[key]=suggestion[key];
     }
     return updated;
    });
   });
  }).catch(()=>{if(!ac.signal.aborted)setStatus('error')});
  return()=>{ac.abort();saveAC.current?.abort();saveAC.current=null};
 },[organizationId,kind,attempt,opened]);
 async function save(){
  if(!snap||saveAC.current||status==='changed')return;
  const profile=normalizeBillingProfile(draft);
  if(!profile){setStatus('invalid');return}
  const ac=new AbortController();saveAC.current=ac;setStatus('saving');
  try{
   const p=await savedBillingProfile(organizationId,ac.signal,{revision:snap.revision,profile});
   if(ac.signal.aborted)return;
   if(!p.profile||p.revision<=snap.revision)throw Error('error');
   setSnap(p);setDraft(p.profile);setStatus('ready');setSaved(true);onSaved?.(p.profile,p.revision);
   window.dispatchEvent(new CustomEvent(BILLING_PROFILE_SAVED_EVENT,{detail:{organizationId}}));
   dialog.current?.close();
  }catch(e){if(!ac.signal.aborted)setStatus(e instanceof Error&&e.message==='changed'?'changed':'error')}
  finally{if(saveAC.current===ac)saveAC.current=null}
 }
 const editButton=<button ref={trigger} type="button" className="button button--outline button--small" aria-haspopup="dialog"
  aria-controls={id+'-dialog'} onClick={open}>{dialogButton??c.edit}</button>;
 const popup=<>
  <div role="status">{saved&&<p>{c.saved}</p>}</div>
  <dialog ref={dialog} id={id+'-dialog'} aria-labelledby={id} className="timeax-subscription-dialog"
   style={{width:'min(640px, calc(100vw - 24px))'}}
   onCancel={e=>{if(saveAC.current)e.preventDefault()}}
   onClick={e=>{if(e.target===e.currentTarget&&!saveAC.current)dialog.current?.close()}}
   onClose={e=>{if(e.target===e.currentTarget){setOpened(false);trigger.current?.focus()}}}>
   <div className="timeax-subscription-sheet">
    <header>
     <h2 id={id}>{c.title}</h2>
     <button type="button" className="button button--outline button--small" disabled={status==='saving'} onClick={()=>dialog.current?.close()}>{c.modalClose}</button>
    </header>
    {opened&&<>
    <p>{c.hint}</p>
    {status==='loading'&&<p role="status">{c.loading}</p>}
    {status==='invalid'&&<p role="alert">{c.invalid}</p>}
    {status==='error'&&<p role="alert">{c.error}</p>}
    {status==='changed'&&<p role="alert">{c.changed}</p>}
    {((!snap&&status==='error')||status==='changed')&&<button type="button" className="button button--outline" onClick={()=>reload(v=>v+1)}>{c.retry}</button>}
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
        onChange={e=>{
         const value=e.currentTarget.value;
         touched.current.add(field);setDraft(v=>({...v,[field]:value}));setStatus('ready');
        }}/>
      </label>)}
      <p>{c.country}</p>
      <button className="button button--primary" type="submit">{status==='saving'?c.saving:c.save}</button>
     </fieldset>
    </form>}
    </>}
   </div>
  </dialog>
 </>;
 return dialogButton!==undefined?<>{editButton}{popup}</>:<section id="billing-profile" className="dashboard-panel" aria-labelledby={id+'-panel'}>
  <div className="panel-heading"><h2 id={id+'-panel'}>{c.title}</h2>{editButton}</div>{popup}
 </section>;
}
