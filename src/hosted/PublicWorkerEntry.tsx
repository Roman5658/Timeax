import {PreselectedNipApplication,readPublicNipTarget} from './PublicNipLookup';
import {locationDirectory,sendLocationApplication} from './CompanyLocations';
import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {Link,useLocation,useNavigate} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {RegistrationFrame,LegalLink} from '../components/PublicExperience';
import {StagingSessionPanel} from '../modules/auth/pages/StagingSessionPanel';
import {createWorkingRegistrationClient,type AccessContext} from '../modules/auth/registration/contract/registration-client';
import {emailInvitations,enrollmentContext,workerCall,type EmailInvitation,type EnrollmentContext} from './worker-enrollment';
import {workerProvisionCopy} from './worker-provisioning-copy';
import {WorkerTermsGate} from './WorkerTermsGate';
import {WorkerFactoryApplication,directFactoryWords,factoryApplicationAvailable} from './FactoryWorkerApplications';
import {ApplicationNameFields} from './ApplicationNameFields';
import {workerRegistrationCopy} from './worker-registration-copy';
import {browserStorage,clearPendingInvite,clearRegistrationDraft,parseWorkerInvitation,readPendingInvite,readRegistrationDraft,savePendingInvite,saveRegistrationDraft,WORKER_INVITE_KEY} from './registration-help';
import {registrationHelpCopy,RequirementsNote,SupportLink,WrongRoleLink} from './RegistrationHelp';
const WORKER_DRAFT_KEY='timeax-worker-registration-draft-v1';

const membershipId=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
type FoundAgency={agency_id:string;name:string;nip:string;verified?:boolean;worksiteId?:string;address?:string};
const invitation=parseWorkerInvitation;
function normalizeNip(raw:string){
 const nip=raw.replace(/[\s-]/g,'');
 return /^\d{10}$/.test(nip)&&! /^(\d)\1{9}$/.test(nip)&&[6,5,7,2,3,4,5,6,7].reduce((s,w,i)=>s+w*Number(nip[i]),0)%11===Number(nip[9])?nip:'';
}

export function PublicWorkerEntry(){
 const {t,i18n}=useTranslation(),copy=workerRegistrationCopy(i18n.resolvedLanguage),loc=useLocation();
 const nipTarget=readPublicNipTarget(loc.hash);
 const [initialInvite,setInitialInvite]=useState(()=>invitation(new URLSearchParams(loc.hash.slice(1)).get('invite')??new URLSearchParams(loc.search).get('invite')??new URLSearchParams(loc.search).get('invitation')??'')||(nipTarget?'':readPendingInvite(browserStorage('local'),WORKER_INVITE_KEY)));
 useEffect(()=>{if(initialInvite)savePendingInvite(browserStorage('local'),WORKER_INVITE_KEY,initialInvite)},[initialInvite]);
 const selected=initialInvite?undefined:nipTarget;
 const client=useMemo(()=>createWorkingRegistrationClient(location.origin,fetch.bind(window),'enrollment'),[]);
 const [scope,S]=useState<AccessContext>(),[checking,C]=useState(true),[revision,R]=useState(0);
 useEffect(()=>{
  const c=new AbortController();C(true);
  void client.context(c.signal).then(next=>{if(!c.signal.aborted)S(next)}).finally(()=>{if(!c.signal.aborted)C(false)});
  return()=>c.abort();
 },[client,revision]);
 useEffect(()=>{
  const url=new URL(location.href);const q=url.searchParams;
  const secret=new URLSearchParams(url.hash.slice(1)).has('invite')||q.has('invite')||q.has('invitation');
  if(secret){q.delete('invite');q.delete('invitation');history.replaceState(history.state,'',url.pathname+url.search)}
 },[]);
 const confirmed=scope?.state==='verified',ready=scope?.workerSelfService===true;
 return <RegistrationFrame title={copy.title} lead={copy.lead}>
  <ol className="enrollment-progress"><li aria-current={!confirmed?'step':undefined} className={confirmed?'complete':undefined}>{copy.account}</li><li aria-current={confirmed?'step':undefined}>{copy.connect}</li></ol>
  {!scope&&checking?<p role="status">{t('closedHosted.checking')}</p>:!ready?
   <div role="status" className="notice-box"><p>{copy.unavailable}</p><button className="button button--outline" type="button" onClick={()=>R(n=>n+1)}>{copy.retry}</button><SupportLink/></div>:
   confirmed?<WorkerTermsGate onSessionExpired={()=>R(n=>n+1)}>{selected&&scope?.state==='verified'&&scope.cabinet?.ops.includes('locationSiteSelection')===true?<PreselectedNipApplication key={selected.worksiteId} target={selected} onSessionExpired={()=>R(n=>n+1)}/>:<WorkerConnectionChoice provisioning={scope?.workerProvisioning===true} locations={scope?.state==='verified'&&scope.cabinet?.ops.includes('locationSiteSelection')===true} initialInvite={initialInvite} onSessionExpired={()=>R(n=>n+1)}/>}</WorkerTermsGate>
   :<>
    <RequirementsNote kind="worker"/>
    <p className="muted-copy">{copy.otpLead} <LegalLink kind="terms" to="/terms/2026-11-27"/></p>
    <StagingSessionPanel purpose="enrollment" guided simple signup onChanged={()=>R(n=>n+1)}/>
    <ManualInviteEntry saved={initialInvite} onSaved={setInitialInvite}/>
    <p><Link to="/login">{copy.loginRoute}</Link></p>
    <WrongRoleLink/>
   </>}
 </RegistrationFrame>;
}

function ManualInviteEntry({saved,onSaved}:{saved:string;onSaved:(code:string)=>void}){
 const {i18n}=useTranslation(),copy=workerRegistrationCopy(i18n.resolvedLanguage),help=registrationHelpCopy(i18n.resolvedLanguage);
 const [value,setValue]=useState(''),[invalid,setInvalid]=useState(false);
 if(saved)return <div className="notice-box" role="status"><p>{help.inviteSaved}</p>
  <button type="button" className="button button--outline" onClick={()=>{clearPendingInvite(browserStorage('local'),WORKER_INVITE_KEY);onSaved('')}}>{help.removeInvite}</button></div>;
 return <form className="auth-form" onSubmit={e=>{e.preventDefault();const code=invitation(value);
   if(!code){setInvalid(true);return}
   savePendingInvite(browserStorage('local'),WORKER_INVITE_KEY,code);setValue('');setInvalid(false);onSaved(code);}}>
  <p id="worker-manual-invite-help" className="muted-copy">{copy.inviteHelp}</p>
  <label className="field-label" htmlFor="worker-manual-invite"><span>{copy.inviteLabel}</span>
   <input id="worker-manual-invite" aria-describedby="worker-manual-invite-help" autoComplete="off" maxLength={512} value={value} onChange={e=>{setValue(e.target.value);setInvalid(false)}}/></label>
  {invalid&&<p role="alert" className="registration-error">{copy.invalidInvite}</p>}
  <button className="button button--outline" disabled={!value.trim()}>{help.saveInvite}</button>
 </form>;
}

function WorkerConnectionChoice(props:{initialInvite:string;onSessionExpired:()=>void;provisioning:boolean;locations:boolean}){
 const {i18n}=useTranslation(),c=directFactoryWords(i18n.language),{search}=useLocation();
 const [ready,setReady]=useState(false),[section,S]=useState<'agency'|'factory'>(()=>!props.initialInvite&&new URLSearchParams(search).get('target')==='factory'?'factory':'agency');
 useEffect(()=>{
  if(props.initialInvite)return;
  const ctrl=new AbortController();
  void factoryApplicationAvailable(ctrl.signal).then(value=>{if(!ctrl.signal.aborted)setReady(value)}).catch(()=>{});
  return()=>ctrl.abort();
 },[props.initialInvite]);
 return <>
  {ready&&<div className="form-actions"><button type="button" className={'button '+(section==='agency'?'button--primary':'button--outline')} aria-pressed={section==='agency'} onClick={()=>S('agency')}>{c.agency}</button>
   <button type="button" className={'button '+(section==='factory'?'button--primary':'button--outline')} aria-pressed={section==='factory'} onClick={()=>S('factory')}>{c.factory}</button></div>}
  {section==='factory'&&ready?<WorkerFactoryApplication onSessionExpired={props.onSessionExpired} locations={props.locations}/>:<WorkerAgencyConnection {...props}/>}
 </>;
}

function WorkerAgencyConnection({initialInvite,onSessionExpired,provisioning,locations}:{initialInvite:string;onSessionExpired:()=>void;provisioning:boolean;locations:boolean}){
 const {t,i18n}=useTranslation(),copy=workerRegistrationCopy(i18n.resolvedLanguage),inviteCopy=workerProvisionCopy(i18n.resolvedLanguage),navigate=useNavigate();
 const [invitations,Inv]=useState<EmailInvitation[]>([]),[invitationError,InviteError]=useState(false);
 const [legacyCode,I]=useState(initialInvite);
 const [draft]=useState(()=>readRegistrationDraft(browserStorage('session'),WORKER_DRAFT_KEY));
 const [nip,N]=useState(draft.nip??'');
 const [value,V]=useState<EnrollmentContext>(),[agency,A]=useState<FoundAgency|null>(),[matches,Matches]=useState<FoundAgency[]>(),[notice,T]=useState(''),[err,E]=useState('');
 const [busy,B]=useState(false),[revision,R]=useState(0),pending=useRef(false);
 const [firstName,setFirstName]=useState(draft.firstName??''),[lastName,setLastName]=useState(draft.lastName??'');
 useEffect(()=>{saveRegistrationDraft(browserStorage('session'),WORKER_DRAFT_KEY,{nip,firstName,lastName})},[nip,firstName,lastName]);
 const names=<ApplicationNameFields first={firstName} last={lastName} onFirst={setFirstName} onLast={setLastName} disabled={busy}/>;
 const expired=useRef(onSessionExpired);expired.current=onSessionExpired;
 useEffect(()=>{
  const c=new AbortController();
  void workerCall('context',undefined,c.signal).then(enrollmentContext).then(v=>{if(!c.signal.aborted)V(v)})
   .catch(e=>{if(!c.signal.aborted){if(e?.message==='login')expired.current();else E(copy.unavailable)}});
  return()=>c.abort();
 },[revision,copy.unavailable]);
 useEffect(()=>{
  if(!provisioning)return;
  const c=new AbortController();InviteError(false);
  void workerCall('email-invitations',undefined,c.signal).then(emailInvitations).then(v=>{if(!c.signal.aborted)Inv(v)})
   .catch(e=>{if(!c.signal.aborted&&e?.message!=='denied')InviteError(true)});
  return()=>c.abort();
 },[revision,provisioning]);
 const acceptInvite=useCallback(async(invite:EmailInvitation)=>{
  if(pending.current)return;pending.current=true;B(true);E('');T('');InviteError(false);
  try{
   const res=await workerCall('accept-email-invitation',{invitationId:invite.id}) as {state?:string;organizationId?:string};
   if(res?.state!=='connected'||res.organizationId!==invite.organizationId)throw Error('unavailable');
   clearPendingInvite(browserStorage('local'),WORKER_INVITE_KEY);clearRegistrationDraft(browserStorage('session'),WORKER_DRAFT_KEY);
   navigate('/workspace/'+invite.organizationId,{replace:true,state:{offerWorkerPassword:true}});
  }catch(e){if(e instanceof Error&&e.message==='login')expired.current();else E(inviteCopy.inviteError)}
  finally{pending.current=false;B(false)}
 },[inviteCopy.inviteError,navigate]);
 const normalized=normalizeNip(nip);
 async function run(task:()=>Promise<void>,errorMessage:string=copy.cannotApply){
  if(pending.current)return;pending.current=true;B(true);E('');T('');
  try{await task()}catch(e){if(e instanceof Error&&e.message==='login')expired.current();else E(errorMessage)}
  finally{pending.current=false;B(false)}
 }
 function search(e:FormEvent){
  e.preventDefault();
  if(!normalized){E(copy.invalidNip);return}
  void run(async()=>{
   A(undefined);Matches(undefined);
   const [result,area]=await Promise.all([
    workerCall('lookup',{nip:normalized}) as Promise<{agency?:FoundAgency|null}>,
    locations?locationDirectory('agency',normalized):Promise.resolve([]),
   ]);
   if(result?.agency!==null&&(!membershipId(result?.agency?.agency_id)||typeof result.agency?.name!=='string'||result.agency.nip!==normalized))throw Error('unavailable');
   const options=[...(result.agency?[result.agency]:[]),...area.map(x=>({
    agency_id:x.id,nip:normalized,name:x.name,worksiteId:x.worksiteId,address:x.address,
   }))];
   Matches(options);A(options.length===1?options[0]:options.length===0?null:undefined);
  },inviteCopy.searchError);
 }
 function apply(kind:'request'|'claim'){
  const body=kind==='request'&&agency?.nip===normalized?{agencyId:agency.agency_id,nip:normalized}:kind==='claim'&&legacyCode?{code:legacyCode}:null;
  if(!body){E(kind==='request'?copy.invalidNip:copy.invalidInvite);return}
  void run(async()=>{
   const name={firstName:firstName.trim(),lastName:lastName.trim()};
   const result=kind==='request'&&agency?.worksiteId
    ?await sendLocationApplication({nip:normalized,organizationId:agency.agency_id,worksiteId:agency.worksiteId,...name})
      .then(r=>({application:{application_id:r.id,status:r.state}}))
    :await workerCall(kind,{...body,...name}) as {application?:{application_id?:string;status?:string}};
   if(!membershipId(result?.application?.application_id))throw Error('unavailable');
   clearRegistrationDraft(browserStorage('session'),WORKER_DRAFT_KEY);
   if(kind==='claim'){clearPendingInvite(browserStorage('local'),WORKER_INVITE_KEY);I('');}
   if(result.application?.status==='pending'||result.application?.status==='approved'){
    navigate('/account',{replace:true,state:{pendingWorkerApplication:result.application.application_id}});return;
   }
   A(undefined);T(copy.applied);R(n=>n+1);
  });
 }
 const workers=value?.memberships.filter(m=>m.role==='worker')??[];
 if(value?.memberships.some(m=>m.role==='agency_admin')&&!workers.length&&!invitations.length)return <p role="status" className="notice-box">{copy.agencySignedIn}</p>;
 return <section aria-label={copy.connect} aria-busy={busy}>
  <p role="status">{legacyCode?copy.invitationMethod:copy.verified}</p>
  {value&&!workers.length&&<p><Link className="button button--outline" to="/account">{t('workerAccount.title')}</Link></p>}
  {invitations.length>0&&<section aria-label={inviteCopy.invitations}><h2>{inviteCopy.invitations}</h2>
   {invitations.map(invite=><article className="notice-box" key={invite.id}><strong>{invite.name}</strong>
    <p>{copy.invitationEffect} <LegalLink kind="privacy" to="/privacy#privacy-responsibility"/></p>
     <p><button type="button" className="button button--primary" disabled={busy||!value} onClick={()=>void acceptInvite(invite)}>{inviteCopy.accept}</button></p>
   </article>)}
  </section>}
  {invitationError&&<p role="status">{inviteCopy.unavailable} <button type="button" className="button button--outline" onClick={()=>R(n=>n+1)}>{copy.retry}</button></p>}
  {value?.applications.map(a=>{
   const current=workers.some(m=>m.organizationId===a.organizationId);
   return <article className="notice-box" key={a.id}><strong>{a.name}</strong><p>{a.status==='pending'?copy.pending:current?copy.approved:copy.accessEnded}</p></article>;
  })}
  {workers.map(m=><p key={m.membershipId}><Link className="button button--primary" to={'/workspace/'+m.organizationId}
   >{copy.workspace}: {m.name}</Link></p>)}
  {value?.applications.some(a=>a.status==='pending')&&<button className="button button--outline" type="button" disabled={busy} onClick={()=>{E('');R(n=>n+1)}}>{copy.checkApplication}</button>}
  <div className="agency-production-leaf">
   {!legacyCode?<>
    <ManualInviteEntry saved="" onSaved={code=>{I(code);E('');T('')}}/>
    <p id="worker-nip-help" className="muted-copy">{copy.nipHelp}</p>
    <form className="auth-form" onSubmit={search}>
     <label className="field-label" htmlFor="worker-nip-connection"><span>{copy.nipLabel}</span><input id="worker-nip-connection" aria-describedby="worker-nip-help" inputMode="numeric" autoComplete="off" required maxLength={24} value={nip} disabled={busy} onChange={e=>{N(e.target.value);A(undefined);Matches(undefined);E('');T('')}}/></label>
     <button className="button button--primary" disabled={busy||!value}>{copy.search}</button>
    </form>
    {agency===null&&<p role="status">{copy.notFound}</p>}
    {matches&&matches.length>1&&<ul className="hosted-site-list">{matches.map(item=><li key={item.agency_id}>
     <button type="button" className="button button--outline" aria-pressed={agency?.agency_id===item.agency_id} disabled={busy}
       onClick={()=>A(item)}>{item.name}{item.address?' · '+item.address:''}</button></li>)}</ul>}
    {agency&&<article className="notice-box"><strong>{agency.name}</strong><p>NIP: {agency.nip}</p>{agency.address&&<p>{agency.address}</p>}{agency.verified===false&&<p>{inviteCopy.unverified}</p>}
      <form className="auth-form" onSubmit={e=>{e.preventDefault();apply('request')}}>{names}
       <button type="submit" className="button button--primary" disabled={busy||!value||!firstName.trim()||!lastName.trim()}>{copy.apply}</button></form></article>}
   </>:<><p id="worker-invite-help" className="muted-copy">{copy.invitationMethod}</p>
    <form className="auth-form" onSubmit={e=>{e.preventDefault();apply('claim')}}>
     {names}
     <button className="button button--primary" disabled={busy||!value||!firstName.trim()||!lastName.trim()}>{copy.inviteAction}</button>
    </form>
    <button type="button" className="button button--outline" disabled={busy} onClick={()=>{clearPendingInvite(browserStorage('local'),WORKER_INVITE_KEY);I('');E('');T('')}}>{copy.nipMethod}</button>
   </>}
  </div>
  {notice&&<p role="status">{notice}</p>}
  {err&&<><p role="alert" className="registration-error">{err}</p><SupportLink/></>}
  {!value&&err&&<button className="button button--outline" type="button" disabled={busy} onClick={()=>{E('');R(n=>n+1)}}>{copy.retry}</button>}
 </section>;
}
