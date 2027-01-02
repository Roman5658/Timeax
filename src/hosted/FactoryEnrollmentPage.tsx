import {clearWorkerMonthCache} from './worker-month-cache';
import {useMemberNames,MemberNamesPanel} from './MemberNames';
import {FactoryIndependencePanel} from './FactoryIndependencePanel';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';import {Link,useLocation,useNavigate} from 'react-router-dom';import {useTranslation} from 'react-i18next';
import {factoryNamedInviteEntryLead} from './FactoryNamedInviteAcceptance';
import {LegalLink,RegistrationFrame} from '../components/PublicExperience';import {StagingSessionPanel} from '../modules/auth/pages/StagingSessionPanel';import {PrivateAccess} from './PrivateAccess';
import {createWorkingRegistrationClient,isEmailIdentityOrigin,type AccessContext} from '../modules/auth/registration/contract/registration-client';
import {workerRegistrationCopy} from './worker-registration-copy';
import {isWorkerLocal} from './worker-enrollment';import {factoryCall,parseSetupContext,type SetupContext} from './factory-enrollment';
import {PasswordResetForm,type LeaderFirstLoginClaim} from './PasswordResetForm';
import {LeaderAccessActivation,leaderAccessStatus,type LeaderAccessStatus,useLeaderAccessCopy} from './LeaderAccessProvision';
import {resolveFactoryClaim} from './factory-claim';
import '../styles/worker-enrollment.css';import '../styles/factory-enrollment.css';
import {AuthAssistant} from './AuthAssistant';
import {RequirementsNote,SupportLink,WrongRoleLink} from './RegistrationHelp';
import {normalizeInviteCode} from './registration-help';
export function FactorySetupPanel({organizationId,revision=0,leader=false}:{organizationId?:string;revision?:number;leader?:boolean}){
 const {t}=useTranslation(),tx=(k:string)=>t('factoryEnrollment.'+k);
 const [context,setContext]=useState<SetupContext>(),[status,setStatus]=useState('checking'),[refresh,setRefresh]=useState(0),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [orgId,setOrgId]=useState(organizationId??''),[name,setName]=useState(''),[siteId,setSiteId]=useState(''),[nip,setNip]=useState(''),[workerId,setWorkerId]=useState(''),[start,setStart]=useState(new Date().toISOString().slice(0,10));
 const {label}=useMemberNames(orgId,revision+refresh);
 const [invite,setInvite]=useState<{code:string;expiresAt:string}>(),[code,setCode]=useState(()=>new URLSearchParams(location.hash.slice(1)).get('invite')??''),[confirmed,setConfirmed]=useState<Record<string,boolean>>({});
 const operation=useRef(crypto.randomUUID()),pending=useRef(false),reload=useCallback(()=>{setContext(undefined);setRefresh(n=>n+1)},[]);
 useEffect(()=>{if(location.hash.startsWith('#invite='))history.replaceState(history.state,'',location.pathname)},[]);
 useEffect(()=>{const c=new AbortController();setStatus('checking');setContext(undefined);void factoryCall('context',undefined,c.signal).then(parseSetupContext).then(v=>{if(!c.signal.aborted){setContext(v);setStatus('verified')}}).catch(e=>{if(!c.signal.aborted)setStatus(['login','denied'].includes(e.message)?e.message:'unavailable')});return()=>c.abort()},[revision,refresh]);
 const admins=context?.memberships.filter(m=>['agency_admin','factory_admin'].includes(m.role))??[],selected=admins.find(m=>m.organizationId===orgId);
 const sites=context?.worksites.filter(w=>w.ownerId===orgId&&w.organizationId===orgId)??[];
 useEffect(()=>{if(context&&!admins.some(m=>m.organizationId===orgId)){setOrgId(admins[0]?.organizationId??'');setSiteId('')}},[context,orgId]);
 async function act(action:string,input:unknown){if(pending.current)return;pending.current=true;setBusy(true);setNotice('');try{
 const result=await factoryCall(action,input);
 if(action==='invite-leader'){const v=result as {code:string;expiresAt:string};if(!/^[0-9a-f]{64}$/.test(v.code??''))throw Error();setInvite(v)}
 if(action==='create-site'){operation.current=crypto.randomUUID();setName('')}
 if(action==='claim-leader')setCode('');
 setNotice('saved');reload();
 }catch{setNotice('uncertain');reload()}finally{pending.current=false;setBusy(false)}}
 const startsAt=()=>start+'T00:00:00.000Z';
 const validStart=()=>/^\d{4}-\d{2}-\d{2}$/.test(start);
 const siteLabel=(id:string)=>context?.worksites.find(w=>w.id===id)?.name??id;
 return <section className="worker-enrollment factory-setup" aria-busy={busy}>
 {!context?<><p className="notice-box" role="status">{t('workerEnrollment.'+status)}</p><Link to="/login">{t('common.login')}</Link></>:<>
 {!context.memberships.length&&<p className="notice-box" role="status">{tx('representativeGate')}</p>}

 {!leader&&admins.length>0&&<>
 <label className="field-label">{tx('organization')}<select value={orgId} disabled={busy} onChange={e=>{setOrgId(e.target.value);setSiteId('');setWorkerId('');setInvite(undefined);operation.current=crypto.randomUUID()}}>{admins.map(m=><option value={m.organizationId} key={m.id}>{m.name} · {tx(m.kind)}</option>)}</select></label>
 {selected&&<><MemberNamesPanel organizationId={orgId} revision={revision+refresh} onChanged={()=>setRefresh(n=>n+1)}/><h2>{tx(selected.kind==='agency'?'internalTitle':'factoryTitle')}</h2><p className="notice-box">{tx(selected.kind==='agency'?'internalHint':'factoryHint')}</p>
 <form className="auth-form" onSubmit={e=>{e.preventDefault();if(name.trim())void act('create-site',{organizationId:orgId,name:name.trim(),operationId:operation.current})}}>
 <label className="field-label">{tx('siteName')}<input value={name} maxLength={120} required disabled={busy} onChange={e=>{setName(e.target.value);operation.current=crypto.randomUUID()}}/></label>
 <button className="button button--primary button--full" disabled={busy||!name.trim()}>{tx('createSite')}</button></form>
 <label className="field-label">{tx('chooseSite')}<select value={siteId} disabled={busy} onChange={e=>setSiteId(e.target.value)}><option value="">{tx('select')}</option>{sites.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
 {selected.kind==='agency'?<form className="auth-form" onSubmit={e=>{e.preventDefault();if(siteId&&workerId&&validStart())void act('assign-internal',{worksiteId:siteId,membershipId:workerId,startsAt:startsAt()})}}>
 <h3>{tx('assignWorker')}</h3><p>{tx('workerReference')}</p><label className="field-label">{tx('worker')}<select value={workerId} disabled={busy} onChange={e=>setWorkerId(e.target.value)}><option value="">{tx('select')}</option>{context.workers.filter(w=>w.organizationId===orgId).map(w=><option key={w.id} value={w.id}>{label(w.id)}</option>)}</select></label>
 <label className="field-label">{tx('starts')}<input type="date" required value={start} disabled={busy} onInput={e=>setStart(e.currentTarget.value)} onChange={e=>setStart(e.target.value)}/></label><button className="button button--primary button--full" disabled={busy||!siteId||!workerId||!validStart()}>{tx('assign')}</button></form>:<>
 <form className="auth-form" onSubmit={e=>{e.preventDefault();if(siteId&&/^[0-9]{10}$/.test(nip))void act('request-connection',{worksiteId:siteId,agencyNip:nip})}}>
 <h3>{tx('requestTitle')}</h3><label className="field-label">{tx('agencyNip')}<input inputMode="numeric" maxLength={10} required value={nip} disabled={busy} onChange={e=>setNip(e.target.value)}/></label><button className="button button--primary button--full" disabled={busy||!siteId||!/^[0-9]{10}$/.test(nip)}>{tx('request')}</button></form>
 <form className="auth-form" onSubmit={e=>{e.preventDefault();if(siteId&&validStart())void act('invite-leader',{worksiteId:siteId,startsAt:startsAt()})}}>
 <h3>{tx('leaderInvite')}</h3><p>{tx('leaderHint')}</p><label className="field-label">{tx('starts')}<input type="date" required value={start} disabled={busy} onInput={e=>setStart(e.currentTarget.value)} onChange={e=>setStart(e.target.value)}/></label>
 <button className="button button--primary button--full" disabled={busy||!siteId||!validStart()||!context.connections.some(c=>c.worksiteId===siteId&&c.state==='active')}>{tx('createInvite')}</button></form>
 {invite&&<div className="notice-box"><p>{tx('oneHour')} {new Date(invite.expiresAt).toLocaleString()}</p><label className="field-label">{tx('inviteCode')}<textarea readOnly rows={3} value={invite.code}/></label><label className="field-label">{tx('inviteLink')}<textarea readOnly rows={4} value={location.origin+'/leader/access#invite='+invite.code}/></label></div>}
 </>}</>}
 </>}
 {leader&&<><h2>{tx('claimTitle')}</h2><p>{tx('codeHint')}</p><form className="auth-form" onSubmit={e=>{e.preventDefault();if(/^[0-9a-f]{64}$/.test(code.trim()))void act('claim-leader',{code:code.trim()});else setNotice('invalidCode')}}>
 <label className="field-label">{tx('inviteCode')}<input autoComplete="off" maxLength={64} value={code} disabled={busy} onChange={e=>setCode(e.target.value)}/></label><button className="button button--primary button--full" disabled={busy||!code.trim()}>{tx('claim')}</button></form></>}
 {context.connections.length>0&&<><h2>{tx('connections')}</h2>{context.connections.map(c=><article className="notice-box" key={c.id}><h3>{c.factoryName} · {c.worksiteName}</h3><p>{tx('agency')}: {c.agencyName}</p><strong data-testid="connection-status">{tx(c.state)}</strong>
 {admins.some(m=>m.organizationId===c.agencyId)&&c.state==='pending'&&<><label className="factory-confirm"><input type="checkbox" checked={!!confirmed[c.id]} onChange={e=>setConfirmed(v=>({...v,[c.id]:e.target.checked}))} disabled={busy}/><span>{tx('confirmSite')}</span></label><button className="button button--primary button--full" disabled={busy||!confirmed[c.id]} onClick={()=>void act('approve-connection',{id:c.id,confirmed:true})}>{tx('approve')}</button><button className="button button--outline button--full" disabled={busy} onClick={()=>void act('decline-connection',{id:c.id})}>{tx('decline')}</button></>}
 {admins.some(m=>m.organizationId===c.agencyId)&&c.state==='active'&&<button className="button button--outline button--full" disabled={busy} onClick={()=>void act('revoke-connection',{id:c.id})}>{tx('revokeConnection')}</button>}</article>)}</>}
 {context.invitations.length>0&&<><h2>{tx('invitations')}</h2>{context.invitations.map(v=><article className="notice-box" key={v.id}><p>{siteLabel(v.worksiteId)} · {tx(v.state)}</p>{v.state==='pending'&&<button className="button button--outline button--full" disabled={busy} onClick={()=>void act('revoke-invitation',{id:v.id})}>{tx('revokeInvite')}</button>}</article>)}</>}
 <h2>{tx('visibleSites')}</h2>{context.worksites.length?<ul>{context.worksites.map(w=><li key={w.organizationId+w.id}>{w.name} · {tx(w.ownerKind==='agency'?'internal':'connected')}</li>)}</ul>:<p data-testid="no-sites">{tx('noSites')}</p>}
 {context.assignments.length>0&&<><h2>{tx('assignments')}</h2>{context.assignments.map(g=><article className="notice-box" key={g.organizationId+g.worksiteId+g.membershipId}><p>{siteLabel(g.worksiteId)}</p><span>{label(g.membershipId)}</span><p>{tx(g.state)} · {new Date(g.startsAt).toLocaleDateString()}</p>{g.state==='active'&&admins.some(m=>m.organizationId===g.organizationId)&&<button className="button button--outline button--full" disabled={busy} onClick={()=>void act('revoke-assignment',{worksiteId:g.worksiteId,membershipId:g.membershipId})}>{tx('revokeAssignment')}</button>}</article>)}</>}
 </>}
 {notice&&<p role={notice==='saved'?'status':'alert'}>{tx(notice)}</p>}
 <button className="button button--outline button--full" disabled={busy||status==='checking'} onClick={reload}>{t('workerEnrollment.refresh')}</button>
 <Link to="/leader/access">{tx('leaderEntry')}</Link><Link to="/register/worker">{t('workerEnrollment.join')}</Link>
 </section>;
}
export function FactoryEnrollmentPage(){
 const {t}=useTranslation(),location=useLocation(),leader=location.pathname==='/leader/access',org=location.pathname.match(/^\/workspace\/([0-9a-f-]+)\/setup$/)?.[1];
 const [revision,setRevision]=useState(0),[access,setAccess]=useState(0);
 if(!org&&isEmailIdentityOrigin(window.location.origin))return <PublicFactoryEntry key={location.pathname} leader={leader} worker={location.pathname==='/factory/team/join'} review={location.pathname==='/factory/review'}/>;
 return <RegistrationFrame title={t(location.pathname==='/factory/review'?'factoryIndependent.reviewTitle':location.pathname==='/factory/team/join'?'factoryIndependent.ownWorkerTitle':!org&&!leader?'factoryIndependent.registerTitle':'factoryEnrollment.'+(leader?'claimTitle':'title'))} lead={t(location.pathname==='/factory/team/join'?'factoryIndependent.workerCodeHint':location.pathname==='/factory/review'?'factoryIndependent.reviewHint':!org&&!leader?'factoryIndependent.independentHint':'factoryEnrollment.lead')}>
 {!isWorkerLocal()&&<><PrivateAccess onOpened={()=>{setAccess(n=>n+1);setRevision(n=>n+1)}}/><StagingSessionPanel key={access} guided purpose={!org&&!leader&&['/register/factory','/factory/register'].includes(location.pathname)?'enrollment':'existing'} audience="workspace" onChanged={()=>setRevision(n=>n+1)}/></>}
 {!leader&&<FactoryIndependencePanel organizationId={org} revision={revision} review={location.pathname==='/factory/review'} worker={location.pathname==='/factory/team/join'}/>}
 {(org||leader)&&<FactorySetupPanel organizationId={org} revision={revision} leader={leader}/>}<AuthAssistant/></RegistrationFrame>;
}

function PublicFactoryEntry({leader,worker,review}:{leader:boolean;worker:boolean;review:boolean}){
 const {t,i18n}=useTranslation(),copy=workerRegistrationCopy(i18n.resolvedLanguage);
 const lc=useLeaderAccessCopy();
 const [firstLoginClaim,setFirstLoginClaim]=useState<LeaderFirstLoginClaim>();
 const leaderSignIn=leader&&!window.location.hash;
 const [leaderEnabled,setLeaderEnabled]=useState(false);
 useEffect(()=>{
  if(!leaderSignIn)return;
  const c=new AbortController();void leaderAccessStatus(c.signal).then(result=>{if(!c.signal.aborted)setLeaderEnabled(result?.enabled===true)});
  return()=>c.abort();
 },[leaderSignIn]);
 const [reset,setReset]=useState<'recover'|'initial'|false>(false),[passwordMode,setPasswordMode]=useState(leaderSignIn),[passwordEmail,setPasswordEmail]=useState('');
 const changed=()=>refresh(n=>n+1);
 const beginFirstLogin=()=>{setFirstLoginClaim(undefined);setReset('initial')};
 const key=leader?'invite':worker?'factoryWorker':'agencyInvite';
 const [initialInvite]=useState(()=>new URLSearchParams(window.location.hash.slice(1)).get(key)??'');
 const [purpose,setPurpose]=useState<'existing'|'enrollment'>(review||(leader&&!initialInvite)?'existing':'enrollment'),[scope,setScope]=useState<AccessContext>(),[revision,refresh]=useState(0),[checking,setChecking]=useState(true);
 const client=useMemo(()=>createWorkingRegistrationClient(window.location.origin,window.fetch.bind(window),purpose),[purpose]);
 // Keep the leader fragment through email verification and reloads until the cabinet route replaces it.
 useEffect(()=>{if(worker&&new URLSearchParams(window.location.hash.slice(1)).has(key))history.replaceState(history.state,'',window.location.pathname+window.location.search)},[key,worker]);
 useEffect(()=>{const c=new AbortController();setChecking(true);void client.context(c.signal).then(v=>{if(!c.signal.aborted)setScope(v)}).finally(()=>{if(!c.signal.aborted)setChecking(false)});return()=>c.abort()},[client,revision]);
 return <RegistrationFrame hideExisting={leaderSignIn||scope?.state==='verified'||review} back={leaderSignIn?'/':undefined} intro={leaderSignIn?{title:lc.workspace,lead:lc.signInLead}:undefined} title={t(leader?(initialInvite?'factoryEnrollment.claimTitle':'factoryEnrollment.leaderLogin'):worker?'factoryIndependent.ownWorkerTitle':review?'factoryIndependent.reviewTitle':'factoryIndependent.registerTitle')} lead={leader&&!initialInvite?'':worker&&!initialInvite?factoryNamedInviteEntryLead(i18n.resolvedLanguage??i18n.language):t(leader?'factoryEnrollment.codeHint':worker?'factoryIndependent.workerCodeHint':review?'factoryIndependent.reviewHint':initialInvite?'factoryIndependent.independentHint':'factoryIndependent.simpleLead')}>
  {reset?<><h2>{reset==='initial'?lc.first:t('factoryIndependent.passwordSetup')}</h2><p>{reset==='initial'?lc.firstLead:t('factoryIndependent.passwordSetupHint')}</p>{reset==='initial'&&<p className="muted-copy"><LegalLink kind="terms" to="/terms/2026-11-27"/> <LegalLink kind="privacy" to="/privacy#privacy-access"/></p>}<PasswordResetForm leaderSetup={reset==='initial'?{label:lc.factoryPassword,differentPassword:lc.differentPassword,passwordHint:lc.passwordHint,incomplete:lc.incomplete,steps:lc.steps,codeHint:lc.codeHint,finish:lc.finish,onActivated:claim=>{setFirstLoginClaim(claim);setReset(false);changed()}}:undefined} onReturn={email=>{setPasswordEmail(email);setReset(false);setPurpose('existing');setPasswordMode(true);changed()}}/></>:checking?<p role="status">{t('closedHosted.checking')}</p>:scope?.state==='verified'?
   leader?(initialInvite?<LeaderInvitationClaim initialInvite={initialInvite}/>:<LeaderCabinetEntry key={revision} onReAuth={changed} onFirstLogin={leaderEnabled?beginFirstLogin:undefined} firstLoginClaim={firstLoginClaim}/>):<><FactoryIndependencePanel initialInvite={initialInvite} revision={revision} worker={worker} review={review}/>{!worker&&<button type="button" className="button button--outline" onClick={()=>setReset('recover')}>{t('factoryIndependent.passwordSetup')}</button>}</>:
   <>
    {!review&&!leaderSignIn&&<div className="form-actions">
     <button className={'button '+(purpose==='enrollment'?'button--primary':'button--outline')} type="button" aria-pressed={purpose==='enrollment'} onClick={()=>setPurpose('enrollment')}>{copy.newAccount}</button>
     <button className={'button '+(purpose==='existing'?'button--primary':'button--outline')} type="button" aria-pressed={purpose==='existing'} onClick={()=>setPurpose('existing')}>{copy.existingAccount}</button>
    </div>}
    {leaderSignIn&&leaderEnabled&&<div className="form-actions"><button type="button" className="button button--primary button--full" onClick={beginFirstLogin}>{lc.first}</button></div>}
    {!leader&&!worker&&!review&&purpose==='enrollment'&&<RequirementsNote kind="factory"/>}
    <p className="muted-copy">{(!leaderSignIn||!passwordMode)&&<>{copy.otpLead} </>}<LegalLink kind="terms" to="/terms/2026-11-27"/> <LegalLink kind="privacy" to="/privacy#privacy-access"/></p>
    {purpose==='existing'&&<div className="form-actions"><button type="button" className="button button--outline" aria-pressed={passwordMode} onClick={()=>setPasswordMode(true)}>{t('factoryIndependent.passwordLogin')}</button><button type="button" className="button button--outline" aria-pressed={!passwordMode} onClick={()=>setPasswordMode(false)}>{t('factoryIndependent.codeLogin')}</button></div>}
    {purpose==='existing'&&passwordMode?<FactoryPasswordLogin initialEmail={passwordEmail} onChanged={changed}/>:<StagingSessionPanel key={purpose} purpose={purpose} guided simple signup={purpose==='enrollment'} onChanged={changed}/>}
    {purpose==='existing'&&<button type="button" className="text-button" onClick={()=>setReset('recover')}>{t('factoryIndependent.passwordSetup')}</button>}
    {!leader&&!worker&&!review&&<WrongRoleLink/>}
   </>}
  <AuthAssistant/>
 </RegistrationFrame>;
}

function FactoryPasswordLogin({initialEmail,onChanged}:{initialEmail:string;onChanged:()=>void}){
 const {t}=useTranslation(),[email,setEmail]=useState(initialEmail),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false),pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>{pending.current?.abort();pending.current=null},[]);
 return <form className="auth-form" aria-busy={busy} onSubmit={async e=>{
  e.preventDefault();if(pending.current)return;const c=new AbortController();pending.current=c;setBusy(true);setFailed(false);
  try{const response=await fetch('/api/timeax/auth/public/password',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal:c.signal,headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({email:email.trim(),password})});
   if(!response.ok||!response.headers.get('content-type')?.startsWith('application/json'))throw Error();
   if(!c.signal.aborted){void clearWorkerMonthCache();onChanged();}
  }catch{if(!c.signal.aborted)setFailed(true)}finally{if(!c.signal.aborted){setPassword('');setBusy(false)}if(pending.current===c)pending.current=null;}
 }}>
  <label className="field-label">E-mail<input type="email" autoComplete="username" required maxLength={254} disabled={busy} value={email} onChange={e=>setEmail(e.target.value)}/></label>
  <label className="field-label">{t('auth.password')}<input type="password" autoComplete="current-password" required maxLength={72} disabled={busy} value={password} onChange={e=>setPassword(e.target.value)}/></label>
  {failed&&<><p role="alert">{t('factoryIndependent.passwordLoginError')}</p><SupportLink/></>}
  <button className="button button--primary" disabled={busy}>{t('factoryIndependent.passwordLogin')}</button>
 </form>;
}

function LeaderCabinetEntry({onReAuth,onFirstLogin,firstLoginClaim}:{onReAuth:()=>void;onFirstLogin?:()=>void;firstLoginClaim?:LeaderFirstLoginClaim}){
 const {t}=useTranslation(),navigate=useNavigate(),lc=useLeaderAccessCopy();
 const [activation,setActivation]=useState<LeaderAccessStatus|null>(null);
 const [cabinet,setCabinet]=useState<{name:string;path:string}[]|null>(null),[unavailable,setUnavailable]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();
  void Promise.all([factoryCall('context',undefined,controller.signal).then(parseSetupContext),firstLoginClaim?Promise.resolve(null):leaderAccessStatus(controller.signal)]).then(([scope,pending])=>{
   if(controller.signal.aborted)return;
   const firstDestination=firstLoginClaim&&resolveFactoryClaim(firstLoginClaim,scope,'team_leader');
   if(firstDestination){navigate(firstDestination,{replace:true});return;}
   const destinations=scope.memberships.flatMap(member=>{
    if(member.kind!=='factory'||member.role!=='team_leader')return [];
    const site=scope.worksites.find(w=>w.ownerId===member.organizationId&&w.organizationId===member.organizationId&&w.ownerKind==='factory'&&w.role==='team_leader');
    const path=site&&resolveFactoryClaim({membershipId:member.id,worksiteId:site.id},scope,'team_leader');
    return path?[{name:member.name,path}]:[];
   });
   if(destinations.length===1&&!pending?.pending){navigate(destinations[0].path,{replace:true});return;}
   setActivation(pending);setCabinet(destinations);
  }).catch(()=>{if(!controller.signal.aborted)setUnavailable(true)});
  return()=>controller.abort();
 },[navigate,firstLoginClaim]);
 if(unavailable)return <p role="alert">{t('factoryEnrollment.uncertain')}</p>;
 if(cabinet===null)return <p role="status">{t('closedHosted.checking')}</p>;
 const firstLoginButton=onFirstLogin&&<button type="button" className="button button--primary button--full" onClick={onFirstLogin}>{lc.first}</button>;
 const activationForm=activation?.pending&&(activation.freshPassword?<LeaderAccessActivation onActivate={async result=>{
  const path=resolveFactoryClaim(result,parseSetupContext(await factoryCall('context')),'team_leader');
  if(!path)throw Error('unavailable');
  navigate(path,{replace:true});
 }}/>:<>{firstLoginButton}<p>{lc.renew}</p><FactoryPasswordLogin initialEmail="" onChanged={onReAuth}/></>);
 if(!cabinet.length)return activationForm||<><p role="status">{lc.noAccess}</p>{firstLoginButton}<details><summary>{lc.legacy}</summary><LeaderInvitationClaim initialInvite=""/></details></>;
 return <>{activationForm}<nav className="form-actions">{cabinet.map(({name,path})=><Link className="button button--primary" key={path} to={path}>{name}</Link>)}</nav></>;
}

function LeaderInvitationClaim({initialInvite}:{initialInvite:string}){
 const {t}=useTranslation(),navigate=useNavigate(),pending=useRef(false),[code,setCode]=useState(initialInvite),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 async function claim(){
  if(pending.current||!normalizeInviteCode(code))return;
  pending.current=true;setBusy(true);setNotice('');
  try{
   const result=await factoryCall('claim-leader',{code:normalizeInviteCode(code)});
   const destination=resolveFactoryClaim(result,parseSetupContext(await factoryCall('context')),'team_leader');
   if(!destination)throw Error('unavailable');
   navigate(destination,{replace:true});
  }catch(e){setNotice(e instanceof Error&&['login','denied'].includes(e.message)?t('workerEnrollment.'+e.message):t('factoryEnrollment.uncertain'))}
  finally{pending.current=false;setBusy(false)}
 }
 return <form className="auth-form" aria-busy={busy} onSubmit={e=>{e.preventDefault();void claim()}}>
  <label className="field-label">{t('factoryEnrollment.inviteCode')}<input autoComplete="off" maxLength={96} required value={code} disabled={busy} onChange={e=>{setCode(e.target.value.replace(/\s+/g,''));setNotice('')}}/></label>
  <button className="button button--primary" disabled={busy||!normalizeInviteCode(code)}>{t('factoryEnrollment.claim')}</button>
  {notice&&<><p role="alert">{notice}</p><SupportLink/></>}
 </form>;
}
