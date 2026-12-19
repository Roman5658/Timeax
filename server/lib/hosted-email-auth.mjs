import {assembleStagingCheckout,configuredSandboxPaymentMerchants} from './paypal-checkout-staging.mjs';
import {OWNER_SELLER_ROLE,OWNER_SELLER_SIGNATURE,ownerSellerSQL} from './owner-seller-profile.mjs';
import {ENTERPRISE_ROLE,ENTERPRISE_RPC,ENTERPRISE_SQL,createEnterpriseQuoteService,createEnterpriseQuoteHandler} from './enterprise-quotes.server.mjs';
import {BILLING_PROFILE_ROLE,BILLING_PROFILE_RPC,BILLING_PROFILE_SQL,createBillingProfileHandler} from './billing-profile.server.mjs';
import {createPublicNipHandler,createPublicNipManagementHandler,NIP_MANAGE_ROLE,NIP_MANAGE_RPC,NIP_MANAGE_SQL,PUBLIC_NIP_ROLE,PUBLIC_NIP_RPC,PUBLIC_NIP_SQL} from './public-nip.server.mjs';
import {BRANCH_SIGNUP_ROLE,BRANCH_SIGNUP_RPC,BRANCH_SIGNUP_SQL,createBranchSignupStore} from './company-location-self-signup.server.mjs';
import {CABINET_ONLY_MODE,CABINET_ONLY_SHA,CABINET_SITE_MODE,CABINET_SITE_SHA,LOCATION_ROLE,LOCATION_RPC,LOCATION_SQL,createLocationStore} from './company-location.server.mjs';
import {assembleSharedStationary,recoverSharedStationary} from '../../tools/nfc-stationary-web/shared-timecards-runtime.mjs';
import {SHARED_NFC_MODE} from '../../tools/nfc-stationary-web/shared-timecards-bridge.mjs';
import {matchesStationaryAgencyPath,matchesStationaryFactoryPath} from '../../tools/nfc-stationary-web/registry-http.mjs';
import {createPushSender,createPushService,createDeferredPushService,PUSH_ROLE,PUSH_SIGNATURE,PUSH_SQL} from './web-push.server.mjs';
import {assembleAgencyOperations,temporaryAgencyLaneError} from './agency-operations.mjs';
import {createFactoryProfileHandler,FACTORY_PROFILE_ROLE,FACTORY_PROFILE_OWNER,FACTORY_PROFILE_RPC,FACTORY_PROFILE_SQL} from './factory-profile.server.mjs';
import {createLeaderAccess,LEADER_ACCESS_ROLE,LEADER_ACCESS_OWNER,LEADER_ACCESS_RPC,LEADER_ACCESS_SQL} from './leader-access.server.mjs';
import {assembleOwnerNfcCancellation} from './owner-nfc-cancellation.mjs';
import {ACCOUNT_ADMIN_ROLE,ACCOUNT_ADMIN_SIGNATURE,ACCOUNT_ADMIN_SQL,ACCOUNT_SUPPORT_ROLE,ACCOUNT_SUPPORT_SIGNATURE,ACCOUNT_SUPPORT_SQL,createAccountAdminHandler} from './account-admin.mjs';
import {createFactorySetupHandler,createFactorySetupStore,FACTORY_SQL} from './factory-enrollment.server.mjs';
import {SESSION_ROLE,SESSION_RPC,SESSION_SQL,PERSISTENT_SESSION_ROLE,PERSISTENT_SESSION_RPC,PERSISTENT_SESSION_SQL,createWebSessionStore} from './web-session-store.mjs';
import {createScopedPgLane} from './scoped-pg.mjs';
import {createWorkspaceReadStore,createWorkspaceReadHandler,WORKSPACE_SQL} from './workspace-read.server.mjs';
import {WORKSPACE_ROLE,WORKSPACE_FUNCTIONS} from './workspace-read.contract.mjs';
import {createEmailIdentityRuntime,assembleScopedPendingStore} from './local-identity-runtime.mjs';
import {createPublicEmailProvider} from './public-email-provider.mjs';
import {createPublicSignupHook} from './public-signup-hook.mjs';
import {createProviderWebhookVerifier,ISSUER} from './provider-adapters.mjs';
import {assembleDirectCalendar,calendarPaths,readSingleCalendarCard} from '../../tools/nfc-stationary-web/hosted-assembly.mjs';
import {assembleStationaryRegistry} from '../../tools/nfc-stationary-web/registry-hosted.mjs';
import {createHmac} from 'node:crypto';
import {openIncidentFile} from './operational-error-storage.mjs';
import {createOwnerPromoTestHandler,ownerPromoTestConfig} from './owner-promo-test.server.mjs';

// Explicit single-process profile. A separate hourly budget bounds aggregate
// email traffic alongside the per-recipient/minute and verification limits.
// Neither forwarded addresses nor browser-supplied identifiers are trusted.
export function createHourlySendBudget(limit,now=Date.now){
 if(!Number.isInteger(limit)||limit<1||limit>100)throw Error('Invalid hourly email budget');
 const admitted=[];
 return ()=>{
  const at=now();
  while(admitted.length&&admitted[0]+3_600_000<=at)admitted.shift();
  if(admitted.length>=limit)return false;
  admitted.push(at);return true;
 };
}

export async function assembleHostedEmailAuth(config,{fetchImpl=globalThis.fetch,laneFactory,now=Date.now,env=process.env}={}){
 if(config?.mode!=='public-email-v1'||config.instances!==1||
  !['https://timeax.pl','https://www.timeax.pl'].includes(config.origin))throw Error('Expected explicit canonical HTTPS email profile');
 if(!/^[a-f0-9]{64}$/.test(config.registrationSha??'')||!/^[a-f0-9]{64}$/.test(config.statusSha??''))
  throw Error('Pinned registration database definitions required');
 const admitSend=createHourlySendBudget(config.hourlyEmailBudget,now);
 const verifyWebhook=createProviderWebhookVerifier(config.webhookSecret);
 const signupHook=createPublicSignupHook({origin:config.origin,verifyWebhook,now});
 const provider=createPublicEmailProvider({publishableKey:config.key,otpLength:config.otpLength,
  signupIntent:signupHook.withRegistrationIntent},{fetchImpl,now});
 const pendingStore=await assembleScopedPendingStore(config,{laneFactory});
 const scoped=laneFactory??createScopedPgLane;
 let sessionStore=null;
 if(config.webSessions){
  const {password,sha,persistent}=config.webSessions;
  const role=persistent?PERSISTENT_SESSION_ROLE:SESSION_ROLE;
  const signature=persistent?PERSISTENT_SESSION_RPC:SESSION_RPC;
  const statement=persistent?PERSISTENT_SESSION_SQL:SESSION_SQL;
  if([config.password,config.agencyOnboardingPassword,config.workspaceReadPassword,config.accountAdmin?.password,config.agencyProductions?.password,...Object.values(config.agencyOperations??{}).map(v=>v?.password)].includes(password))throw Error('Independent session credential required');
  const lane=scoped({host:config.host,ca:config.ca,role,password,namespace:'timeax_api',
   functions:[{signature,owner:'postgres',sha256:sha}],statements:[statement]});
  await lane.preflight();
  sessionStore=createWebSessionStore(lane,{persistent});
 }
 let onboardingStore=null,workspaceFactory=null,sharedWorkspaceStore=null,accountAdminFactory=null,agencyProductionsFactory=null;
 if(config.selfService!==undefined){
  const credentials=[config.password,config.agencyOnboardingPassword,config.workspaceReadPassword];
  if(config.selfService?.mode!=='verified-email-agency-v1'||! /^[a-f0-9]{64}$/.test(config.selfService.functionSha??'')||
   credentials.some(p=>typeof p!=='string'||p.length<24)||new Set(credentials).size!==credentials.length)
   throw Error('Independent onboarding credentials required');
  const signature='timeax_api.self_service_agency(text,text,text,text)';
  const statement='SELECT timeax_api.self_service_agency($1::text,$2::text,$3::text,$4::text) AS organization_id';
  const createStatement="WITH receipt AS MATERIALIZED (SELECT set_config('timeax.registration_terms_version',$5::text,true) AS version) SELECT timeax_api.self_service_agency($1::text,$2::text,$3::text,$4::text) AS organization_id FROM receipt WHERE receipt.version=$5::text";
  const lane=scoped({host:config.host,ca:config.ca,role:'timeax_agency_onboarding_login',
   password:config.agencyOnboardingPassword,namespace:'timeax_api',functions:[{signature,owner:'postgres',sha256:config.selfService.functionSha}],statements:[statement,createStatement]});
  const workspaces=scoped({host:config.host,ca:config.ca,role:WORKSPACE_ROLE,password:config.workspaceReadPassword,
   namespace:'timeax_api',functions:WORKSPACE_FUNCTIONS,statements:[WORKSPACE_SQL]});
  await Promise.all([workspaces.preflight(),lane.preflight()]);
  async function read(identity,name=null,nip=null,termsVersion=null){
   const args=[identity.issuer,identity.subject,name,nip];
   const result=await (termsVersion?lane.query(createStatement,[...args,termsVersion]):lane.query(statement,args));
   if(result?.rows?.length!==1||!Object.hasOwn(result.rows[0],'organization_id'))throw Error('Workspace result unavailable');
   return result.rows[0].organization_id;
  }
  onboardingStore={get:identity=>read(identity),create:(identity,draft)=>read(identity,draft.agencyName,draft.nip,draft.termsVersion)};
  sharedWorkspaceStore=createWorkspaceReadStore(workspaces);
  workspaceFactory=resolveSession=>createWorkspaceReadHandler({origin:config.origin,store:sharedWorkspaceStore,resolveSession,now});
 }
 if(config.agencyProductions&&![config.password,config.agencyOnboardingPassword,config.workspaceReadPassword,config.accountAdmin?.password].includes(config.agencyProductions.password)){
  const {password,functionSha}=config.agencyProductions;
  const lane=scoped({host:config.host,ca:config.ca,role:'timeax_factory_setup_login',password,namespace:'timeax_api',
   functions:[{signature:'timeax_api.factory_setup(text,text,text,jsonb)',owner:'timeax_factory_setup_owner',sha256:functionSha}],statements:[FACTORY_SQL]});
  if(await lane.preflight().then(()=>true,()=>false))agencyProductionsFactory=resolveSession=>createFactorySetupHandler({origin:config.origin,resolveSession,
    store:createFactorySetupStore(lane),productionRoles:true,now});
 }
 let locationStore=null;
 const locationKey=env.TIMEAX_LOCATION_CABINET_DB,locationSha=env.TIMEAX_LOCATION_CABINET_RPC_SHA256;
 const locationMode=env.TIMEAX_LOCATION_MODE;
 const exactLocationPin=locationMode===CABINET_SITE_MODE?CABINET_SITE_SHA:locationMode===CABINET_ONLY_MODE?CABINET_ONLY_SHA:null;
 if(exactLocationPin&&onboardingStore&&sessionStore&&/^[-_A-Za-z0-9]{43,128}$/.test(locationKey??'')&&locationSha===exactLocationPin&&
  ![config.password,config.agencyOnboardingPassword,config.workspaceReadPassword,config.webSessions?.password,
   config.accountAdmin?.password,config.accountAdmin?.support?.password,config.agencyProductions?.password,
   env.TIMEAX_WEB_PUSH_DB,env.TIMEAX_LEADER_ACCESS_DB,env.TIMEAX_FACTORY_PROFILE_DB,
   ...Object.values(config.agencyOperations??{}).map(v=>v?.password)].includes(locationKey)){
  try{
   const lane=scoped({host:config.host,ca:config.ca,role:LOCATION_ROLE,password:locationKey,namespace:'timeax_api',
    functions:[{signature:LOCATION_RPC,owner:'postgres',sha256:locationSha}],statements:[LOCATION_SQL]});
   await lane.preflight();
   locationStore=createLocationStore(lane,{mode:locationMode});
  }catch{/* Leave the unconfigured feature off, not ordinary sign-in. */}
 }
 const nipPassword=env.TIMEAX_PUBLIC_NIP_DB,nipSha=env.TIMEAX_PUBLIC_NIP_RPC_SHA256;
 let publicNipLane=null;
 if(locationStore?.mode===CABINET_SITE_MODE&&/^[-_A-Za-z0-9]{43,128}$/.test(nipPassword??'')&&/^[a-f0-9]{64}$/.test(nipSha??'')&&
  ![config.password,config.agencyOnboardingPassword,config.workspaceReadPassword,config.webSessions?.password,config.accountAdmin?.password,
    config.accountAdmin?.support?.password,config.agencyProductions?.password,locationKey,env.TIMEAX_WEB_PUSH_DB,env.TIMEAX_LEADER_ACCESS_DB,
    env.TIMEAX_FACTORY_PROFILE_DB,env.TIMEAX_BRANCH_SELF_SIGNUP_DB,...Object.values(config.agencyOperations??{}).map(v=>v?.password)].includes(nipPassword)){
  try{const lane=scoped({host:config.host,ca:config.ca,role:PUBLIC_NIP_ROLE,password:nipPassword,namespace:'timeax_api',functions:[{signature:PUBLIC_NIP_RPC,owner:'postgres',sha256:nipSha}],statements:[PUBLIC_NIP_SQL]});
   await lane.preflight();publicNipLane=lane;
  }catch{/* public lookup is optional, not part of signup readiness */}
 }
 const publicNip=createPublicNipHandler({origin:config.origin,lane:publicNipLane,now});
 const managePassword=env.TIMEAX_NIP_MANAGEMENT_DB,manageSha=env.TIMEAX_NIP_MANAGEMENT_RPC_SHA256;
 let publicNipManagementFactory=null;
 if(publicNipLane&&/^[-_A-Za-z0-9]{43,128}$/.test(managePassword??'')&&/^[a-f0-9]{64}$/.test(manageSha??'')&&
  ![nipPassword,config.password,config.agencyOnboardingPassword,config.workspaceReadPassword,config.webSessions?.password,
   config.accountAdmin?.password,config.accountAdmin?.support?.password,config.agencyProductions?.password,locationKey,
   env.TIMEAX_WEB_PUSH_DB,env.TIMEAX_LEADER_ACCESS_DB,env.TIMEAX_FACTORY_PROFILE_DB,
   ...Object.values(config.agencyOperations??{}).map(v=>v?.password)].includes(managePassword)){
  try{const manageLane=scoped({host:config.host,ca:config.ca,role:NIP_MANAGE_ROLE,password:managePassword,namespace:'timeax_api',
   functions:[{signature:NIP_MANAGE_RPC,owner:'postgres',sha256:manageSha}],statements:[NIP_MANAGE_SQL]});
   await manageLane.preflight();publicNipManagementFactory=resolveSession=>createPublicNipManagementHandler({origin:config.origin,lane:manageLane,resolveSession,now});
  }catch{/* Management remains unavailable without its own pinned least-privilege lane. */}
 }
 let branchSignupStore=null;
 const branchKey=env.TIMEAX_BRANCH_SELF_SIGNUP_DB,branchSha=env.TIMEAX_BRANCH_SELF_SIGNUP_RPC_SHA256;
 if(onboardingStore&&sessionStore&&locationStore&&/^[-_A-Za-z0-9]{43,128}$/.test(branchKey??'')&&/^[a-f0-9]{64}$/.test(branchSha??'')&&
  Object.entries(env).every(([key,value])=>key==='TIMEAX_BRANCH_SELF_SIGNUP_DB'||value!==branchKey)){
  try{
   const lane=scoped({host:config.host,ca:config.ca,role:BRANCH_SIGNUP_ROLE,password:branchKey,namespace:'timeax_api',
    functions:[{signature:BRANCH_SIGNUP_RPC,owner:'postgres',sha256:branchSha}],statements:[BRANCH_SIGNUP_SQL]});
   await lane.preflight();
   branchSignupStore=createBranchSignupStore(lane);
  }catch{/* Leave the authorization-gated feature off. */}
 }
 const sharedNfcSha=env.TIMEAX_NFC_SHARED_RPC_SHA256;
 const sharedNfcSelected=env.TIMEAX_NFC_CALENDAR_MODE===SHARED_NFC_MODE;
 const agencyOperationsFactory=await assembleAgencyOperations(config,scoped,{now,sharedWorkspaceStore,sharedNfcSha,factoryOwnNfc:env.TIMEAX_FACTORY_OWN_NFC==='stationary-v1'});
 let pushService;
 const password=env.TIMEAX_WEB_PUSH_DB,sha=env.TIMEAX_WEB_PUSH_RPC_SHA256,publicKey=env.TIMEAX_WEB_PUSH_PUBLIC_KEY,privateKey=env.TIMEAX_WEB_PUSH_PRIVATE_KEY;
 let leaderAccess=null;
 const leaderKey=env.TIMEAX_LEADER_ACCESS_DB,leaderSha=env.TIMEAX_LEADER_ACCESS_RPC_SHA256,leaderPepper=env.TIMEAX_LEADER_ACCESS_PEPPER;
 if(agencyProductionsFactory&&sessionStore&&/^[-_A-Za-z0-9]{43,128}$/.test(leaderKey??'')&&/^[a-f0-9]{64}$/.test(leaderSha??'')&&
  /^[a-f0-9]{64}$/.test(leaderPepper??'')&&![config.password,config.agencyOnboardingPassword,config.workspaceReadPassword,config.webSessions?.password,
   config.accountAdmin?.password,config.accountAdmin?.support?.password,config.agencyProductions?.password,env.TIMEAX_WEB_PUSH_DB,...Object.values(config.agencyOperations??{}).map(v=>v?.password)].includes(leaderKey)){
  try{
   const db=scoped({host:config.host,ca:config.ca,role:LEADER_ACCESS_ROLE,password:leaderKey,namespace:'timeax_api',functions:[{signature:LEADER_ACCESS_RPC,owner:LEADER_ACCESS_OWNER,sha256:leaderSha}],statements:[LEADER_ACCESS_SQL]});
   await db.preflight();leaderAccess=createLeaderAccess({origin:config.origin,lane:db,pepper:Buffer.from(leaderPepper,'hex'),now});
  }catch{/* Keep existing sign-in and invitations available. */}
 }
 let enterpriseQuotes=null,enterpriseQuoteFactory=null;
 const enterpriseKey=env.TIMEAX_ENTERPRISE_QUOTE_DB,enterpriseSha=env.TIMEAX_ENTERPRISE_QUOTE_RPC_SHA256;
 if(sessionStore&&config.accountAdmin&&config.webSessions?.persistent&&env.TIMEAX_ENTERPRISE_QUOTE_MODE==='quote-only-v1'&&
  /^[-_A-Za-z0-9]{43,128}$/.test(enterpriseKey??'')&&/^[a-f0-9]{64}$/.test(enterpriseSha??'')&&
  Object.entries(env).every(([key,value])=>key==='TIMEAX_ENTERPRISE_QUOTE_DB'||value!==enterpriseKey)){
  try{
   const lane=scoped({host:config.host,ca:config.ca,role:ENTERPRISE_ROLE,password:enterpriseKey,namespace:'timeax_api',
    functions:[{signature:ENTERPRISE_RPC,owner:'postgres',sha256:enterpriseSha}],statements:[ENTERPRISE_SQL]});
   enterpriseQuotes=createEnterpriseQuoteService(lane);
   enterpriseQuoteFactory=resolveSession=>createEnterpriseQuoteHandler({origin:config.origin,service:enterpriseQuotes,resolveSession,now});
  }catch{console.warn('[timeax-enterprise-quote] configuration unavailable')}
 }
 const firstPurchaseFactory=assembleStagingCheckout({env,config,scoped,workspaces:sharedWorkspaceStore,fetchImpl,now});
 let billingProfileFactory=null;
 const billingKey=env.TIMEAX_BILLING_PROFILE_DB,billingSha=env.TIMEAX_BILLING_PROFILE_RPC_SHA256;
 if(sessionStore&&config.webSessions?.persistent&&env.TIMEAX_BILLING_PROFILE_MODE==='buyer-profile-v1'&&
  /^[-_A-Za-z0-9]{43,128}$/.test(billingKey??'')&&/^[a-f0-9]{64}$/.test(billingSha??'')&&
  Object.entries(env).every(([key,value])=>key==='TIMEAX_BILLING_PROFILE_DB'||value!==billingKey)){
  try{
   const lane=scoped({host:config.host,ca:config.ca,role:BILLING_PROFILE_ROLE,password:billingKey,namespace:'timeax_api',
    functions:[{signature:BILLING_PROFILE_RPC,owner:'postgres',sha256:billingSha}],statements:[BILLING_PROFILE_SQL]});
   // Each actual lane query validates its role and fingerprint. Avoid
   // opening a new billing-only connection during an overlapping rollout.
   billingProfileFactory=resolveSession=>createBillingProfileHandler({origin:config.origin,lane,resolveSession,now});
  }catch(error){
   const code=['28P01','28000','53300','57P03','ETIMEDOUT','ECONNREFUSED','ENOTFOUND','ECONNRESET'].includes(error?.code)?error.code:
    ['DB TLS identity not verified','DB role preflight denied','RPC definition missing','RPC fingerprint preflight denied','Approved RPC fingerprint missing','DB lane configuration denied','DB CA invalid'].includes(error?.message)?error.message:'connection-or-permission';
   console.warn('[timeax-billing-profile] configuration unavailable',code);
  }
 }
 let factoryProfileFactory=null;
 const factoryProfileKey=env.TIMEAX_FACTORY_PROFILE_DB,factoryProfileSha=env.TIMEAX_FACTORY_PROFILE_RPC_SHA256;
 if(sessionStore&&/^[-_A-Za-z0-9]{43,128}$/.test(factoryProfileKey??'')&&/^[a-f0-9]{64}$/.test(factoryProfileSha??'')&&
  ![config.password,config.agencyOnboardingPassword,config.workspaceReadPassword,config.webSessions?.password,
   config.accountAdmin?.password,config.accountAdmin?.support?.password,config.agencyProductions?.password,leaderKey,password,
   ...Object.values(config.agencyOperations??{}).map(v=>v?.password)].includes(factoryProfileKey)){
  try{
   const lane=scoped({host:config.host,ca:config.ca,role:FACTORY_PROFILE_ROLE,password:factoryProfileKey,namespace:'timeax_api',
    functions:[{signature:FACTORY_PROFILE_RPC,owner:FACTORY_PROFILE_OWNER,sha256:factoryProfileSha}],statements:[FACTORY_PROFILE_SQL]});
   await lane.preflight();factoryProfileFactory=resolveSession=>createFactoryProfileHandler({origin:config.origin,lane,resolveSession,now});
  }catch{/* Profile settings stay unavailable until their isolated SQL lane is ready. */}
 }
 const nfcPasswords=[config.password,config.agencyOnboardingPassword,config.workspaceReadPassword,config.webSessions?.password,config.accountAdmin?.password,config.accountAdmin?.support?.password,config.agencyProductions?.password,password,...Object.values(config.agencyOperations??{}).map(v=>v?.password)];
 const stationaryRegistry=sessionStore&&config.webSessions?.persistent
  ? await assembleStationaryRegistry({origin:config.origin,issuer:ISSUER,scoped,host:config.host,ca:config.ca,env,now,usedPasswords:[...nfcPasswords,env.TIMEAX_NFC_CALENDAR_DB,env.TIMEAX_OWNER_NFC_CANCEL_DB]})
  :null;
 let recordingReady=Promise.resolve(false);
 const stationaryCalendarFactory=sessionStore&&config.webSessions?.persistent&&sharedNfcSelected
  ? resolveManagedSession=>{
   const live=recoverSharedStationary(()=>assembleSharedStationary({origin:config.origin,issuer:ISSUER,resolveManagedSession,
    mode:env.TIMEAX_NFC_CALENDAR_MODE,lane:agencyOperationsFactory?.sharedNfc,vaultConfig:env.TIMEAX_STATIONARY_CARD_VAULT,
    recoveryConfig:env.TIMEAX_NFC_CARD_KEY_RECOVERY,factoryOwnEnabled:env.TIMEAX_FACTORY_OWN_NFC==='stationary-v1',now}),{now});
   return {matches:path=>calendarPaths.has(path)||matchesStationaryAgencyPath(path)||matchesStationaryFactoryPath(path),handle:async request=>{
    const app=await live();
    if(!app)return Response.json({error:'not-enabled'},{status:503,headers:{'Cache-Control':'no-store'}});
    const path=new URL(request.url).pathname;
    if(app.matchesFactory(path))return app.factory?app.factory(request):Response.json({error:'not-enabled'},{status:503,headers:{'Cache-Control':'no-store'}});
    return app.matchesAgency(path)?app.agency(request):app.calendar(request);
   }};
  }
  :sessionStore&&config.webSessions?.persistent&&env.TIMEAX_NFC_CALENDAR_MODE==='verified-card-direct-calendar-v1'
  ? (resolveManagedSession)=>{
   const handle=assembleDirectCalendar({origin:config.origin,issuer:ISSUER,resolveManagedSession,
    loadCard:env.TIMEAX_NFC_SELF_SERVICE==='agency-stationary-v1'?stationaryRegistry?.loadCard:readSingleCalendarCard(env.TIMEAX_NFC_CALENDAR_CARD),createLane:scoped,now,
    usedPasswords:[config.password,config.agencyOnboardingPassword,config.workspaceReadPassword,config.webSessions?.password,config.accountAdmin?.password,config.accountAdmin?.support?.password,config.agencyProductions?.password,password,...Object.values(config.agencyOperations??{}).map(v=>v?.password)],
    config:{host:config.host,ca:config.ca,optIn:env.TIMEAX_NFC_CALENDAR_MODE,password:env.TIMEAX_NFC_CALENDAR_DB,sha:env.TIMEAX_NFC_CALENDAR_RPC_SHA256}}).catch(()=>()=>Response.json({error:'not-enabled'},{status:503,headers:{'Cache-Control':'no-store'}}));
   recordingReady=handle.then(entry=>entry.nfcRecordingReady===true,()=>false);
   return {matches:path=>calendarPaths.has(path),handle:async request=>(await handle)(request)};
  }:null;
 const stationaryAgencyFactory=stationaryRegistry?(resolveManagedSession)=>{
  const agency=stationaryRegistry.createHandler(resolveManagedSession);
  return {...agency,handle:async request=>await recordingReady?agency.handle(request):
   Response.json({error:'not-enabled'},{status:503,headers:{'Cache-Control':'no-store'}})};
 }:null;
 if(config.accountAdmin&&![config.password,config.agencyOnboardingPassword,config.workspaceReadPassword].includes(config.accountAdmin.password)){
  const {keySha,password,functionSha}=config.accountAdmin;
  const lane=scoped({host:config.host,ca:config.ca,role:ACCOUNT_ADMIN_ROLE,password,namespace:'timeax_api',
   functions:[{signature:ACCOUNT_ADMIN_SIGNATURE,owner:'postgres',sha256:functionSha}],statements:[ACCOUNT_ADMIN_SQL]});
  // A missing admin migration must never take normal login or registration down.
  if(await lane.preflight().then(()=>true,()=>false)){
   let supportLane=null;
   const support=config.accountAdmin.support;
   if(support&&![password,config.password,config.agencyOnboardingPassword,config.workspaceReadPassword,config.webSessions?.password,config.agencyProductions?.password,
    ...Object.values(config.agencyOperations??{}).map(v=>v?.password)].includes(support.password)){
    try{
     const candidate=scoped({host:config.host,ca:config.ca,role:ACCOUNT_SUPPORT_ROLE,password:support.password,namespace:'timeax_api',
      functions:[{signature:ACCOUNT_SUPPORT_SIGNATURE,owner:'postgres',sha256:support.sha}],statements:[ACCOUNT_SUPPORT_SQL]});
     await candidate.preflight();supportLane=candidate;
    }catch{/* keep existing owner admin available if support is not configured */}
   }
   const nfcCancellationFactory=supportLane&&sessionStore&&config.webSessions?.persistent
    ?await assembleOwnerNfcCancellation({origin:config.origin,env,host:config.host,ca:config.ca,issuer:ISSUER,scoped,now,
      usedPasswords:[config.password,config.agencyOnboardingPassword,config.workspaceReadPassword,config.webSessions?.password,password,support?.password,
       config.agencyProductions?.password,env.TIMEAX_WEB_PUSH_DB,env.TIMEAX_NFC_CALENDAR_DB,...Object.values(config.agencyOperations??{}).map(v=>v?.password)]})
    :null;
   let sellerLane=null;
   const sellerPassword=env.TIMEAX_OWNER_SELLER_DB,sellerSha=env.TIMEAX_OWNER_SELLER_RPC_SHA256;
   if(/^[-_A-Za-z0-9]{43,128}$/.test(sellerPassword??'')&&/^[a-f0-9]{64}$/.test(sellerSha??'')&&
      ![password,config.password,support?.password,config.workspaceReadPassword,config.agencyOnboardingPassword].includes(sellerPassword)){
    try{
     sellerLane=scoped({host:config.host,ca:config.ca,role:OWNER_SELLER_ROLE,password:sellerPassword,namespace:'timeax_api',
      functions:[{signature:OWNER_SELLER_SIGNATURE,owner:'postgres',sha256:sellerSha}],statements:[ownerSellerSQL]});
    }catch{/* seller setup must not block other owner tools */}
   }
   const sellerRouting=sellerLane&&firstPurchaseFactory?configuredSandboxPaymentMerchants(env):null;
   accountAdminFactory=(revoked,incidents,resolve)=>createAccountAdminHandler({origin:config.origin,keySha,lane,sellerLane,sellerRouting,supportLane,revoked,now,incidents,enterpriseQuotes,
    testCohortEnabled:env.TIMEAX_ENABLE_TEST_COHORT_RESET==='true',
    nfcCancellation:nfcCancellationFactory?.(resolve)??null});
  }
 }
 if(sessionStore&&/^[-_A-Za-z0-9]{43,128}$/.test(password??'')&&/^[a-f0-9]{64}$/.test(sha??'')&&
  ![config.password,config.agencyOnboardingPassword,config.workspaceReadPassword,config.webSessions?.password,config.accountAdmin?.password,config.agencyProductions?.password,...Object.values(config.agencyOperations??{}).map(v=>v?.password)].includes(password)){
  try{
   const report=event=>console.info('[timeax-web-push] '+JSON.stringify(event));
   const send=createPushSender({publicKey,privateKey,report},fetchImpl);
   const db=scoped({host:config.host,ca:config.ca,role:PUSH_ROLE,password,namespace:'timeax_api',functions:[{signature:PUSH_SIGNATURE,owner:'postgres',sha256:sha}],statements:[PUSH_SQL]});
   // Push is a background worker, not a prerequisite for the HTTP listener.
   // Its first database check is deferred and retries only known transient failures.
   pushService=createDeferredPushService({
    recoverable:temporaryAgencyLaneError,
    async initialize(){
     await db.preflight();
     return createPushService({origin:config.origin,lane:db,publicKey,send,report});
    }
   });
  }catch{}
 }
 const promoTest=sharedWorkspaceStore?ownerPromoTestConfig(env):null;
 const ownerPromoTestFactory=promoTest?resolveSession=>createOwnerPromoTestHandler({origin:config.origin,config:promoTest,
  store:sharedWorkspaceStore,resolveSession,now}):null;
 const incidentStorage=accountAdminFactory?await openIncidentFile(env.TIMEAX_INCIDENT_JOURNAL_DIR):null;
 const incidentScopeKey=accountAdminFactory?createHmac('sha256',Buffer.from(config.accountAdmin.keySha,'hex')).update('timeax:operational-incidents:scope-key:v2').digest():undefined;
 return createEmailIdentityRuntime({captureNfcOtpProof:sharedNfcSelected&&typeof env.TIMEAX_NFC_CARD_KEY_RECOVERY==='string',incidentStorage,incidentScopeKey,origin:config.origin,provider,pendingStore,otpLength:config.otpLength,admitSend,signupHook,now,onboardingStore,locationStore,publicNip,publicNipManagementFactory,branchSignupStore,workspaceFactory,accountAdminFactory,agencyProductionsFactory,agencyOperationsFactory,sessionStore,pushService,stationaryCalendarFactory,stationaryAgencyFactory,leaderAccess,factoryProfileFactory,billingProfileFactory,enterpriseQuoteFactory,ownerPromoTestFactory,firstPurchaseFactory});
}
