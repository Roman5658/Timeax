import {createIssuedArchiveAmountsStore,ISSUED_ARCHIVE_ROLE,ISSUED_ARCHIVE_OWNER,ISSUED_ARCHIVE_RPC,ISSUED_ARCHIVE_SHA,ISSUED_ARCHIVE_SQL} from './issued-archive-amounts.server.mjs';
import {createAccountantLinkHandler,isAccountantLinkRoute} from './accountant-links.server.mjs';
import {createAgencyProfileHandler,createAgencyProfileStore,AGENCY_PROFILE_SIGNATURE,AGENCY_PROFILE_SQL} from './agency-profile.mjs';
import {INTEGRATED_LANES} from './integrated.contract.mjs';
import {createWorkspaceReadStore,WORKSPACE_SQL} from './workspace-read.server.mjs';
import {WORKSPACE_ROLE,WORKSPACE_FUNCTIONS} from './workspace-read.contract.mjs';
import {createWorkerProvisioning,WORKER_PROVISIONING_SIGNATURE,WORKER_PROVISIONING_ROLE,WORKER_PROVISIONING_SQL} from './worker-provisioning.mjs';
import {createWorkerEnrollmentHandler} from './worker-enrollment.server.mjs';
import {createWorkerInvitationMailer} from './worker-invitation-mail.mjs';
import {hasWorkerPasswordScope} from './worker-password.server.mjs';
import {createWorkerTerms,WORKER_TERMS_ROLE,WORKER_TERMS_SIGNATURE,WORKER_TERMS_SQL} from './worker-terms.mjs';
import {createTimecardsHandler} from './timecards.server.mjs';
import {createFactoryTimecardsHandler} from './factory-timecards.server.mjs';
import {ownStaffAction,ownStaffAllowed,ownStaffRoute} from './factory-own-staff.server.mjs';
import {createPayslipsHandler} from './payslips.server.mjs';
import {createMemberNamesHandler} from './member-names.server.mjs';
import {createAccountHandler} from './worker-account.server.mjs';
import {createFactoryRegistrationHandler} from './factory-registration.server.mjs';
import {createPayNoticeHandler,createPayNoticeStore,payNoticeRoute,PAY_NOTICE_SIGNATURE,PAY_NOTICE_ROLE,PAY_NOTICE_SQL} from './pay-notices.server.mjs';
import {createPayEstimateHandler,createPayEstimateStore,payEstimateRoute,PAY_ESTIMATE_SIGNATURE,PAY_ESTIMATE_ROLE,PAY_ESTIMATE_SQL} from './pay-estimates.server.mjs';
import {createInboxHandler,createInboxStore,inboxRoute,INBOX_SIGNATURE,INBOX_ROLE,INBOX_SQL} from './inbox.server.mjs';
import {createTeamHandler,createTeamStore,TEAM_SQL,TEAM_RANGE_SQL,TEAM_FUNCTION} from './team-workflow.server.mjs';
import {logDenied} from './denied-log.mjs';

const id='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const orgRoute=(prefix,actions)=>new RegExp('^/api/'+prefix+'/('+id+')/(?:'+actions+')$');
const specs={
 payNotices:{handler:createPayNoticeHandler,match:payNoticeRoute},
 estimates:{handler:createPayEstimateHandler,match:payEstimateRoute},
 inbox:{handler:createInboxHandler,match:inboxRoute},
 profile:{handler:createAgencyProfileHandler,match:new RegExp('^/api/agency-profile/('+id+')(?:/worksite/'+id+')?/(?:context|settings)$')},
 worker:{handler:createWorkerEnrollmentHandler,match:new RegExp('^/api/worker-enrollment/(?:agency/('+id+')(?:/(?:invite|approve|provision|directory|cards|send-invitation|joins))?|context|lookup|request|claim|application-details|email-invitations|accept-email-invitation|terms)$')},
 timecards:{handler:createTimecardsHandler,match:orgRoute('timecards','context|context-live|archive-list|create|worker-correct|worker-cancel|staff-cancel|archive|backdated-list|backdated-read|earlier-list|earlier-approve|earlier-reject|earlier-edit|earlier-accept|earlier-dispute|(?:read|history)/'+id)},
 factoryTimecards:{handler:createFactoryTimecardsHandler,match:orgRoute('factory-timecards','context|receipt-history|worker-shift-page|create|correct|worker-cancel|staff-cancel|worker-request-review|review-request-confirm|review-request-correct|review-request-reject|set-nfc-presence|presence-create|presence-observe|presence-select-nfc|presence-select-foreman|presence-confirm|presence-cancel|presence-restore|presence-correct|approve-receipt|return-receipt|agency-site-sheet-preview|agency-site-sheet-save|agency-site-sheet-list|agency-site-sheet-read/'+id+'|set-mode|propose-placement|approve-placement|revoke-placement|review|confirm|dispute|send|history|read/'+id+'|'+ownStaffRoute)},
 issuedArchive:{handler:createPayslipsHandler,match:orgRoute('payslips','issued-archive-amounts')},
 payroll:{handler:createPayslipsHandler,match:orgRoute('payslips','context|settings|group|group-member|rate|create|assign|save|delete-draft|issue|staff-publication-history|staff-publication-period|read/'+id)},
 names:{handler:createMemberNamesHandler,match:orgRoute('member-names','context|set')},
 account:{handler:createAccountHandler,match:/^\/api\/personal-account\/(?:context|export|agency-context|end-membership)$/},
 registration:{handler:createFactoryRegistrationHandler,match:/^\/api\/factory-registration\/(?:context|submit|review|invite-worker|claim-worker|revoke-worker|invite-factory|claim-agency-invitation|revoke-agency-invitation|lookup-factory|prepare-factory|preview-factory-invitation|submit-invited-factory|invite-named-worker|list-named-worker-invites|self-named-worker-invites|claim-named-worker|revoke-named-worker-invite)$/},
 team:{handler:createTeamHandler,match:orgRoute('team','context|badge|home|worker-absence-page|read|message|absence|set-absence-routing|schedule|schedule-range|update-plan|cancel|save-template|delete-template|invite-accountant|revoke-accountant')}
};
const agencyTeamActions=new Set(['context','badge','home','worker-absence-page','read','message','set-absence-routing','schedule','update-plan','cancel','invite-accountant','revoke-accountant']);
const workerTeamActions=new Set(['context','badge','home','read','message','absence','update-plan','cancel','save-template','delete-template']);
const agencyFactoryActions=new Set(['context','receipt-history','propose-placement','revoke-placement','approve-receipt','return-receipt','agency-site-sheet-preview','agency-site-sheet-save','agency-site-sheet-list']);
const leaderFactoryWrites=new Set(['create','correct','set-mode','review','send','history','revoke-placement','review-request-confirm','review-request-correct','review-request-reject','set-nfc-presence','presence-create','presence-observe','presence-select-nfc','presence-select-foreman','presence-confirm','presence-cancel','presence-restore','presence-correct']);
const factoryChatActions=new Set(['context','badge','read','message']);
const factoryWorkerTeamActions=new Set(['context','badge','home','read','message','absence','cancel']);
const leaderTeamActions=new Set(['context','badge','read','message','schedule','schedule-range','update-plan','cancel']);
function workerWorkspaceAction(name,pathname,method){
 // Factory create is separately checked in its RPC against the worker's own
 // active placement, connection and exact existing factory self-entry policy.
 if(method==='POST')return name==='timecards'&&/\/(create|worker-correct|worker-cancel|earlier-accept|earlier-dispute)$/.test(pathname)||name==='factoryTimecards'&&/\/(create|correct|worker-cancel|worker-request-review|worker-shift-page|confirm|dispute|history)$/.test(pathname);
 if(method!=='GET')return false;
 return name==='timecards'&&new RegExp('/(?:context|context-live|history/'+id+')$').test(pathname)
  ||['factoryTimecards','names'].includes(name)&&pathname.endsWith('/context')
  ||name==='payroll'&&new RegExp('/(?:context|read/'+id+')$').test(pathname);
}
const lanes=[{id:'issuedArchive',role:ISSUED_ARCHIVE_ROLE,functions:[{signature:ISSUED_ARCHIVE_RPC,owner:ISSUED_ARCHIVE_OWNER}],statements:[ISSUED_ARCHIVE_SQL],create:createIssuedArchiveAmountsStore},{id:'payNotices',role:PAY_NOTICE_ROLE,functions:[{signature:PAY_NOTICE_SIGNATURE,owner:'postgres'}],statements:[PAY_NOTICE_SQL],create:createPayNoticeStore},
 {id:'estimates',role:PAY_ESTIMATE_ROLE,functions:[{signature:PAY_ESTIMATE_SIGNATURE,owner:'postgres'}],statements:[PAY_ESTIMATE_SQL],create:createPayEstimateStore},
 {id:'inbox',role:INBOX_ROLE,functions:[{signature:INBOX_SIGNATURE,owner:'postgres'}],statements:[INBOX_SQL],create:createInboxStore},...INTEGRATED_LANES.filter(l=>l.id!=='factory'),
 {id:'profile',role:'timeax_agency_profile_login',functions:[{signature:AGENCY_PROFILE_SIGNATURE,owner:'postgres'}],statements:[AGENCY_PROFILE_SQL],create:createAgencyProfileStore},
 {id:'team',role:'timeax_team_login',functions:[TEAM_FUNCTION],statements:[TEAM_SQL,TEAM_RANGE_SQL],create:createTeamStore}];
const key=v=>typeof v==='string'&&/^[-_A-Za-z0-9]{43,128}$/.test(v);
const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
export function managedAgencyOperations(env){
 try{
  const v=JSON.parse(env.TIMEAX_AGENCY_OPERATIONS??'null');
  if(!v||Array.isArray(v)||typeof v!=='object')return null;
  const workerPassword=env.TIMEAX_WORKER_CONNECTION_DB,workerSha=env.TIMEAX_WORKER_CONNECTION_RPC_SHA256;
  if(key(workerPassword)&&sha(workerSha))v.workerProvisioning={password:workerPassword,sha:workerSha};
  const termsPassword=env.TIMEAX_WORKER_TERMS_DB,termsSha=env.TIMEAX_WORKER_TERMS_RPC_SHA256;
  if(key(termsPassword)&&sha(termsSha))v.workerTerms={password:termsPassword,sha:termsSha};
  const profileFingerprint=env.TIMEAX_AGENCY_PROFILE_RPC_SHA256;
  if(sha(profileFingerprint)&&v.profile&&typeof v.profile==='object'&&!Array.isArray(v.profile))
   v.profile={...v.profile,hashes:{...v.profile.hashes,[AGENCY_PROFILE_SIGNATURE]:profileFingerprint}};
  const timecardsFingerprint=env.TIMEAX_AGENCY_TIMECARDS_RPC_SHA256;
  if(sha(timecardsFingerprint)&&v.timecards&&typeof v.timecards==='object'&&!Array.isArray(v.timecards))
   v.timecards={...v.timecards,hashes:{...v.timecards.hashes,['timeax_api.timecards(text,text,text,jsonb)']:timecardsFingerprint}};
  const factoryFingerprint=env.TIMEAX_FACTORY_TIMECARDS_RPC_SHA256;
  if(sha(factoryFingerprint)&&v.factoryTimecards&&typeof v.factoryTimecards==='object'&&!Array.isArray(v.factoryTimecards))
   v.factoryTimecards={...v.factoryTimecards,hashes:{...v.factoryTimecards.hashes,['timeax_api.factory_timecards(text,text,text,jsonb)']:factoryFingerprint}};
  const teamFingerprint=env.TIMEAX_AGENCY_TEAM_RPC_SHA256;
  if(sha(teamFingerprint)&&v.team&&typeof v.team==='object'&&!Array.isArray(v.team))
   v.team={...v.team,hashes:{...v.team.hashes,[TEAM_FUNCTION.signature]:teamFingerprint}};
  const registrationFingerprint=env.TIMEAX_FACTORY_REGISTRATION_RPC_SHA256;
  if(sha(registrationFingerprint)&&v.registration&&typeof v.registration==='object'&&!Array.isArray(v.registration))
   v.registration={...v.registration,hashes:{...v.registration.hashes,['timeax_api.factory_registration(text,text,text,jsonb)']:registrationFingerprint}};
  if(key(env.TIMEAX_INBOX_DB)&&sha(env.TIMEAX_INBOX_RPC_SHA256))v.inbox={password:env.TIMEAX_INBOX_DB,hashes:{[INBOX_SIGNATURE]:env.TIMEAX_INBOX_RPC_SHA256}};
  if(key(env.TIMEAX_PAY_ESTIMATE_DB)&&sha(env.TIMEAX_PAY_ESTIMATE_RPC_SHA256))v.estimates={password:env.TIMEAX_PAY_ESTIMATE_DB,hashes:{[PAY_ESTIMATE_SIGNATURE]:env.TIMEAX_PAY_ESTIMATE_RPC_SHA256}};
  if(key(env.TIMEAX_PAY_NOTICE_DB)&&sha(env.TIMEAX_PAY_NOTICE_RPC_SHA256))v.payNotices={password:env.TIMEAX_PAY_NOTICE_DB,hashes:{[PAY_NOTICE_SIGNATURE]:env.TIMEAX_PAY_NOTICE_RPC_SHA256}};
  if(env.TIMEAX_ISSUED_ARCHIVE_READ_MODE==='exact-internal-v1'&&key(env.TIMEAX_ISSUED_ARCHIVE_READ_DB))
   v.issuedArchive={password:env.TIMEAX_ISSUED_ARCHIVE_READ_DB,mode:'exact-internal-v1',hashes:{[ISSUED_ARCHIVE_RPC]:ISSUED_ARCHIVE_SHA}};
  else delete v.issuedArchive;
  return v;
 }catch{return null}
}
// Deployment overlap can briefly exhaust connections or hit the driver's
// query deadline. Retry those failures once without weakening the DB checks.
export function temporaryAgencyLaneError(error){
 const code=error?.code??'',message=error?.message??'';
 return /^08[A-Z0-9]{3}$/.test(code)||['53300','57P01','57P02','57P03','57014','ECONNRESET','ETIMEDOUT','ECONNREFUSED','EPIPE'].includes(code)
  ||code==='XX000'&&/^(?:FATAL: )?\((?:ECIRCUITBREAKER\) failed to retrieve database credentials after multiple attempts, new connections are temporarily blocked|EAUTHQUERY\) auth_query secret check timed out)$/i.test(message)
  ||/^(Query read timeout|Connection terminated(?: due to connection timeout| unexpectedly)?|timeout exceeded when trying to connect)$/i.test(message);
}
async function preflightAgencyLane(db,options){
 // Assembly runs while other lanes still hold pooler connections, so a
 // temporary failure gets a few spaced retries before the lane is kept
 // in recoverable mode below.
 for(let attempt=0;;attempt++){
  try{await db.preflight(options);return}catch(error){
   if(!temporaryAgencyLaneError(error)||attempt>=2)throw error;
   await new Promise(resolve=>setTimeout(resolve,650*(attempt+1)));
  }
 }
}
const safeLaneFailure=error=>{
 const code=error?.code??'';
 if(/^[0-9A-Z]{5}$/.test(code))return 'db-'+code;
 if(['ECONNRESET','ETIMEDOUT','ECONNREFUSED','EPIPE','ENOTFOUND'].includes(code))return code;
 return ['DB TLS identity not verified','DB role preflight denied','RPC definition missing',
  'RPC fingerprint preflight denied','Approved RPC fingerprint missing','DB lane configuration denied',
  'DB CA invalid','Query read timeout','timeout exceeded when trying to connect'].includes(error?.message)
  ?error.message:'unclassified';
};
export async function assembleAgencyOperations(config,lane,{now=Date.now,sharedWorkspaceStore=null,sharedNfcSha,factoryOwnNfc=false}={}){
 if(!config.agencyOperations||!config.selfService)return null;
 const common={host:config.host,ca:config.ca,namespace:'timeax_api'};
 const used=[config.password,config.agencyOnboardingPassword,config.workspaceReadPassword,config.agencyProductions?.password,config.accountAdmin?.password];
 // These configured routes can recover after a temporary deployment collision.
 // Their scoped DB operation repeats the exact TLS, role, grant and RPC
 // fingerprint checks before each read or write. All permanent denials stay closed.
 // Every lane recovers from a temporary startup failure: its guarded
 // queries repeat the full TLS/role/RPC attestation, so keeping the
 // handler cannot weaken checks, while dropping the lane would disable
 // a whole section (company settings, payslips) until the next deploy.
 const recoverableLanes=new Set(lanes.map(l=>l.id));
 // Confirm access to the worker account and attendance lanes first. Office
 // features remain available once attested, but don't compete with this boot phase.
 const essentialLanes=new Set(['worker','timecards','factoryTimecards','account']);
 const checkLane=async l=>{
  const entry=config.agencyOperations[l.id];
  if(l.id==='issuedArchive'&&(entry?.mode!=='exact-internal-v1'||entry?.hashes?.[ISSUED_ARCHIVE_RPC]!==ISSUED_ARCHIVE_SHA))return null;
  if(!key(entry?.password)||used.includes(entry.password)||lanes.some(other=>other.id!==l.id&&config.agencyOperations[other.id]?.password===entry.password)
   ||l.id==='team'&&(!key(entry.inviteKey)||entry.inviteKey===entry.password)||!l.functions.every(fn=>entry.hashes&&sha(entry.hashes[fn.signature])))return null;
  try{
   const db=lane({...common,role:l.role,password:entry.password,...(l.id==='timecards'&&sharedNfcSha?{sharedNfcSha}:{}),functions:l.functions.map(fn=>({...fn,sha256:entry.hashes[fn.signature]})),statements:l.statements});
   try{await preflightAgencyLane(db,{discard:true})}catch(error){
    if(!recoverableLanes.has(l.id)||!temporaryAgencyLaneError(error))throw error;
    console.warn('[timeax-agency-ops] '+l.id+' temporarily unavailable at startup; guarded requests can recover');
   }
   return [l.id,l.create(db),entry.inviteKey,db.sharedNfc];
  }catch(error){
   console.warn('[timeax-agency-ops] '+l.id+' unavailable at startup reason='+safeLaneFailure(error));
   return null;
  }
 };
 async function bootPhase(jobs,max){
  const results=new Array(jobs.length);
  let cursor=0;
  await Promise.all(Array.from({length:Math.min(max,jobs.length)},async()=>{
   while(cursor<jobs.length){const index=cursor++;results[index]=await jobs[index]()}
  }));
  return results;
 }
 const ready=(await bootPhase(lanes.filter(l=>essentialLanes.has(l.id)).map(l=>()=>checkLane(l)),3)).filter(Boolean);
 let workerTerms;
 const terms=config.agencyOperations.workerTerms;
 if(ready.some(([id])=>id==='worker')&&key(terms?.password)&&sha(terms?.sha)
  &&!used.includes(terms.password)&&!Object.entries(config.agencyOperations).some(([id,value])=>id!=='workerTerms'&&value?.password===terms.password)){
  try{
   const db=lane({...common,role:WORKER_TERMS_ROLE,password:terms.password,
    functions:[{signature:WORKER_TERMS_SIGNATURE,owner:'postgres',sha256:terms.sha}],statements:[WORKER_TERMS_SQL]});
   try{await preflightAgencyLane(db,{discard:true})}catch(error){
    if(!temporaryAgencyLaneError(error))throw error;
    // Do not disable worker sign-in for the lifetime of a process after a
    // startup timeout. Every ensuing query still performs the full role and
    // RPC attestation before reading or writing a versioned acceptance.
    console.warn('[timeax-worker-terms] transient startup failure; guarded requests can recover');
   }
   workerTerms=createWorkerTerms(db);
  }catch{}
 }
 const configureProvisioning=async()=>{
  const extra=config.agencyOperations.workerProvisioning;
  if(!ready.some(([id])=>id==='worker')||!key(extra?.password)||!sha(extra?.sha)
   ||used.includes(extra.password)||Object.entries(config.agencyOperations).some(([id,value])=>id!=='workerProvisioning'&&value?.password===extra.password))return;
  try{
   const db=lane({...common,role:WORKER_PROVISIONING_ROLE,password:extra.password,
    functions:[{signature:WORKER_PROVISIONING_SIGNATURE,owner:'postgres',sha256:extra.sha}],statements:[WORKER_PROVISIONING_SQL]});
   await preflightAgencyLane(db,{discard:true});
   return createWorkerProvisioning(db);
  }catch{}
 };
 // Provisioning depends on the worker lane. It shares the same cap as
 // office checks; free slots don't wait for slower tasks in the phase.
 const [provisioning,...office]=await bootPhase([configureProvisioning,...lanes.filter(l=>!essentialLanes.has(l.id)).map(l=>()=>checkLane(l))],3);
 ready.push(...office.filter(Boolean));
 if(!ready.length)return null;
 const workerStore=ready.find(([id])=>id==='worker')?.[1];
 const workerSession=workerStore&&workerTerms?async actor=>{
  const rows=await workerStore.call('context',actor),memberships=rows.length===1?rows[0].value?.memberships:null;
  return Array.isArray(memberships)&&memberships.length>0&&memberships.every(m=>m?.role==='worker')&&await workerTerms.accepted(actor)===true;
 }:undefined;
 const workerPassword=workerStore&&workerTerms?async actor=>{
  const rows=await workerStore.call('context',actor);
  // The provider's credential belongs to the person, so a worker-only route
  // must never change a password for an account with another active role.
  return rows.length===1&&hasWorkerPasswordScope(rows[0].value)&&await workerTerms.accepted(actor)===true;
 }:undefined;
 const access=sharedWorkspaceStore??createWorkspaceReadStore(lane({...common,role:WORKSPACE_ROLE,password:config.workspaceReadPassword,functions:WORKSPACE_FUNCTIONS,statements:[WORKSPACE_SQL]}));
 const invitationMailer=provisioning?createWorkerInvitationMailer():null;
 const factory=resolveSession=>{
  const accountantTeam=ready.find(([name])=>name==='team');
  const issuedArchive=ready.find(([name])=>name==='issuedArchive')?.[1];
  const accountantPayroll=ready.find(([name])=>name==='payroll');
  const accountant=accountantTeam&&accountantPayroll?createAccountantLinkHandler({origin:config.origin,team:accountantTeam[1],key:accountantTeam[2],payroll:accountantPayroll[1],resolveSession,now}):null;
  const handlers=ready.map(([name,store,inviteKey])=>{
   const spec=specs[name];
   return [spec.match,spec.handler({origin:config.origin,now,store,inviteKey,factoryOwnNfc,issuedArchiveStore:name==='issuedArchive'?store:undefined,issuedArchiveAmountsEnabled:name==='timecards'&&!!issuedArchive&&!!accountantPayroll,provisioning:name==='worker'?provisioning:undefined,invitationMailer:name==='worker'?invitationMailer:undefined,workerTerms:name==='worker'?workerTerms:undefined,requireWorkerTerms:name==='worker',agencyOnly:spec.agencyOnly,personalReadOnly:name==='account',revokeSessions:async()=>{},
    resolveSession:async request=>{
     const session=await resolveSession(request);
     if(session.state!=='verified')return session;
     const pathname=new URL(request.url).pathname;
     const organization=spec.match.exec(pathname)?.[1];
     // These routes already lock and verify the exact agency administrator in their RPC.
     if(!organization||name==='worker')return session;
     const scope=await access.get(session,organization);
     const action=pathname.slice(pathname.lastIndexOf('/')+1);
     // Month reads denied by the workspace gate surface as 401 login in the
     // handler; log the real role/kind so they are diagnosable, not silent.
     const gateDenied=()=>{if(name==='team'&&action==='home'||name==='timecards'&&action==='context-live')
      logDenied({lane:name,action,role:scope?.membership?.role,kind:scope?.organization?.kind,reason:'workspace-gate'});
      return {state:'anonymous'}};
     if(name==='payNotices')return scope?.organization.kind==='agency'&&scope.membership.role==='worker'&&await workerTerms?.accepted(session)===true&&await session.isActive()?
      {...session,workspaceRole:'worker',workspaceMembershipId:scope.membership.id}:{state:'anonymous'};
     if(name==='estimates')return scope?.organization.kind==='agency'&&scope.membership.role==='agency_admin'&&await session.isActive()?session:{state:'anonymous'};
     if(name==='inbox'){
      const role=scope?.membership.role;
      const allowed=scope?.organization.kind==='agency'?role==='agency_admin'||role==='worker'&&await workerTerms?.accepted(session)===true:
       scope?.organization.kind==='factory'&&(role==='factory_admin'||role==='team_leader'||role==='worker'&&await workerTerms?.accepted(session)===true);
      return allowed&&await session.isActive()?session:{state:'anonymous'};
     }
     const ownAction=name==='factoryTimecards'?pathname.split('/')[4]:undefined;
     if(ownStaffAction(ownAction)){
      const role=scope?.membership.role;
      return scope?.organization.kind==='factory'&&ownStaffAllowed(role,ownAction,request.method)&&
       (role!=='worker'||await workerTerms?.accepted(session)===true)&&await session.isActive()?
       {...session,workspaceRole:role,workspaceOrganizationKind:'factory',workspaceMembershipId:scope.membership.id}:{state:'anonymous'};
     }
     if(scope?.organization.kind==='factory'){
      const role=scope.membership.role,method=request.method;
      const context=method==='GET'&&action==='context';
      const allowed=role==='factory_admin'&&(name==='factoryTimecards'&&(context||method==='POST'&&['approve-placement','revoke-placement'].includes(action))
       ||name==='names'&&(context||method==='POST'&&action==='set')||name==='team'&&factoryChatActions.has(action))
       ||role==='team_leader'&&(name==='team'&&leaderTeamActions.has(action)||name==='names'&&context
        ||name==='factoryTimecards'&&(context||method==='GET'&&(action==='receipt-history'||new RegExp('/read/'+id+'$').test(pathname))||method==='POST'&&leaderFactoryWrites.has(action)));
      const workerChat=role==='worker'&&name==='team'&&factoryWorkerTeamActions.has(action)&&await workerTerms?.accepted(session)===true;
      // Team handler immediately rechecks this same session before any operation, and again before reply.
      return (allowed||workerChat)&&(name==='team'||await session.isActive())?{...session,workspaceRole:role,workspaceOrganizationKind:'factory',workspaceMembershipId:scope.membership.id}:gateDenied();
     }
     if(name==='issuedArchive')return scope?.organization.kind==='agency'&&scope.membership.role==='agency_admin'&&await session.isActive()?{...session,workspaceRole:'agency_admin',workspaceMembershipId:scope.membership.id}:{state:'anonymous'};
     if(scope?.organization.kind!=='agency')return gateDenied();
     if(scope.membership.role==='agency_admin')return (name!=='team'||agencyTeamActions.has(action))
      &&!(name==='timecards'&&action==='create')&&(name!=='factoryTimecards'||agencyFactoryActions.has(action)||request.method==='GET'&&new RegExp('/(?:read|agency-site-sheet-read)/'+id+'$').test(pathname))
      &&(name==='team'||await session.isActive())?(['timecards','team'].includes(name)?{...session,workspaceRole:'agency_admin',workspaceMembershipId:scope.membership.id}:session):{state:'anonymous'};
     if(scope.membership.role==='worker'&&(name==='team'?workerTeamActions.has(action):workerWorkspaceAction(name,pathname,request.method))
      &&await workerTerms?.accepted(session)===true&&(name==='team'||await session.isActive()))
       return {...session,workspaceRole:'worker',workspaceMembershipId:scope.membership.id,workspaceWorksites:scope.worksites.map(w=>w.id)};
     return gateDenied();
    }})];
  });
  const registration=ready.find(([name])=>name==='registration')?.[1];
  const privateFactory=registration?{
   get:async actor=>{const value=await registration.invoke(actor,'context',{});return value.privateRegistration===true?value.privateWorkspaceId??null:undefined},
   create:async (actor,input)=>(await registration.invoke(actor,'create-private',input)).organizationId,
  }:null;
  return {privateFactory,enabled:[...ready.map(([name])=>name),...(provisioning?['workerProvisioning']:[]),...(workerTerms?['workerTerms']:[])],provisioning,workerSession,workerPassword,workerSelfService:ready.some(([name])=>name==='worker'),find:path=>accountant&&isAccountantLinkRoute(path)?accountant:handlers.find(([match])=>match.test(path))?.[1]};
 };
 const sharedNfc=ready.find(([name])=>name==='timecards')?.[3];
 return sharedNfc?Object.assign(factory,{sharedNfc}):factory;
}
