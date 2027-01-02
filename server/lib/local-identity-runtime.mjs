import {enterpriseQuotePath} from './enterprise-quotes.server.mjs';
import {billingProfilePath} from './billing-profile.server.mjs';
import {ownerPromoTestPath} from './owner-promo-test.server.mjs';
import {isScopedReadQuery} from './scoped-read-query.mjs';
import {logDenied} from './denied-log.mjs';
import {ACCOUNT_ADMIN_ROUTE} from './account-admin.mjs';
import {createOperationalErrorJournal} from './operational-error-journal.mjs';
import {createSupportRequests} from './support-requests.mjs';
import {createHash,randomBytes} from 'node:crypto';
import {SESSION_RENEWAL_WINDOW_MS,SESSION_TTL_SECONDS} from './web-session-store.mjs';
import {createPublicEmailRoutes} from './public-email-routes.mjs';
import {createWorkerPasswordHandler,WORKER_PASSWORD_PATH} from './worker-password.server.mjs';
import {NIP_MANAGE_PATH,PUBLIC_NIP_PATH} from './public-nip.server.mjs';
import {createAgencyOnboardingRoutes} from './agency-onboarding.server.mjs';
import {createPublicEmailProvider} from './public-email-provider.mjs';
import {createAgencyPendingHandler} from './agency-pending.server.mjs';
import {createScopedPgLane} from './scoped-pg.mjs';
import {createPendingStore,pendingStatements} from './pending-store.server.mjs';
import {ISSUER} from './provider-adapters.mjs';
import {factoryProfilePath} from './factory-profile.server.mjs';
import {leaderAccessPath} from './leader-access.server.mjs';
import {readBody} from './session-router.mjs';
import {createAssistantHandler,ASSISTANT_PATH,ASSISTANT_REPORT_PATH} from './ai-assistant.server.mjs';
import {createCabinetGate} from './cabinet-rate-limit.mjs';
const endpoint='/v1/session/timeax-email',logout='/api/timeax/auth/public/logout',workerSession='/api/timeax/auth/public/worker-session';
const ttl=900,workerPasswordProofMs=5*60_000;
const loopback=/^http:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}$/;
const reply=(status,body,headers={})=>new Response(body===undefined?null:JSON.stringify(body),{status,headers:{
 'Content-Type':'application/json','Cache-Control':'private, no-store','Vary':'Cookie',...headers}});
const idFrom=(request,name)=>{
 const value=request.headers.get('cookie')??'';
 if(value.length>8192)return null;
 const matching=value.split(';').map(p=>p.trim()).filter(p=>p.startsWith(name+'='));
 const id=matching.length===1?matching[0].slice(name.length+1):'';
 return /^[A-Za-z0-9_-]{43}$/.test(id)?id:null;
};
export function createLocalIdentityRuntime({origin,...options}){
 if(!loopback.test(origin))throw Error('The local listener must use a loopback origin');
 return createEmailIdentityRuntime({origin,...options,localLoopback:true,admitSend:()=>true,signupHook:null});
}
export function createEmailIdentityRuntime({origin,provider,pendingStore,otpLength,admitSend,signupHook,onboardingStore=null,locationStore=null,publicNip=null,publicNipManagementFactory=null,branchSignupStore=null,workspaceFactory=null,accountAdminFactory=null,agencyProductionsFactory=null,agencyOperationsFactory=null,sessionStore=null,pushService=null,stationaryCalendarFactory=null,stationaryAgencyFactory=null,incidentStorage=null,supportStorage=null,incidentScopeKey,leaderAccess=null,factoryProfileFactory=null,billingProfileFactory=null,enterpriseQuoteFactory=null,ownerPromoTestFactory=null,localLoopback=false,captureNfcOtpProof=false,now=Date.now,env=process.env,assistantFetch}){
 if(!localLoopback && (!['https://timeax.pl','https://www.timeax.pl'].includes(origin)||typeof signupHook?.handler!=='function'))
  throw Error('HTTPS Timeax signup must use the verified provider hook');
 const name=localLoopback?'timeax-loopback-email-identity':'__Host-timeax-email-identity';
 const cookieEnd='=; Max-Age=0; Path=/; '+(localLoopback?'':'Secure; ')+'HttpOnly; SameSite=Strict';
 const cookie=(id,age)=>name+'='+id+'; Max-Age='+age+'; Path=/; '+(localLoopback?'':'Secure; ')+'HttpOnly; SameSite=Strict';
 const sessionMaxAge=sessionStore?.maxAge??SESSION_TTL_SECONDS;
 const cabinetGate=createCabinetGate({sessionCookieName:name,now});
 const sessions=new Map(),removedSubjects=new Map(),workerProofs=new Map(),leaderPasswordProofs=new Map(),nfcOtpProofs=new Map(),sessionUpgrades=new Map();
 const incidents=accountAdminFactory?createOperationalErrorJournal({now,scopeKey:incidentScopeKey,storage:incidentStorage}):null;
 const supportRequests=createSupportRequests({now,storage:supportStorage});
 let journalTimer=null;
 function purge(){
  const current=now();
  for(const [id,proof] of nfcOtpProofs)if(proof.until<=current)nfcOtpProofs.delete(id);
  for(const [id,proof] of workerProofs)if(proof.expiresAt<=current)workerProofs.delete(id);
  for(const [id,proof] of leaderPasswordProofs)if(proof.expiresAt<=current)leaderPasswordProofs.delete(id);
  for(const [id,s] of sessions)if(s.expiresAt<=current)sessions.delete(id);
  for(const [subject,until] of removedSubjects)if(until<=current)removedSubjects.delete(subject);
 }
 // One request resolves its session once, however many handlers ask, and
 // isActive reuses that read instead of repeating the store lookup before,
 // during and after the operation. Expiry and in-process revocation are
 // still checked on every isActive call; the generation bump on logout and
 // revocation below forces a fresh store read after either. A revocation
 // made outside this process is seen by the next request, as before for any
 // check that already ran.
 let sessionGeneration=0;
 const resolvedRequests=new WeakMap();
 const resolve=request=>{
  const known=resolvedRequests.get(request);
  if(known)return known;
  const pending=(async()=>{
   purge();const id=idFrom(request,name),local=sessions.get(id),s=local??await sessionStore?.get(id);
   const active=id&&s&&s.expiresAt>now()&&!removedSubjects.has(s.subject);
   if(active&&s.issuer===ISSUER)incidents?.actor(request,s.subject);
   // The first isActive re-reads the store (a logout elsewhere since resolve
   // must be seen); repeats within the request reuse that one read.
   let checked;
   const isActive=async()=>{
    if(s.expiresAt<=now()||removedSubjects.has(s.subject))return false;
    if(local)return sessions.get(id)===s;
    if(!checked||checked.generation!==sessionGeneration){
     const entry={generation:sessionGeneration,
      value:sessionStore.get(id).then(stored=>stored?.subject===s.subject)};
     // A transient store failure must not poison every later check in
     // this request: the next isActive re-reads instead of rethrowing.
     entry.value.catch(()=>{if(checked===entry)checked=undefined});
     checked=entry;
    }
    return checked.value;
   };
   return active?{issuer:s.issuer,subject:s.subject,email:s.email,emailConfirmed:true,isAnonymous:false,expiresAt:s.expiresAt,
    state:'verified',leaderPasswordFresh:leaderPasswordProofs.get(id)?.subject===s.subject,nfcEmailOtpAt:nfcOtpProofs.get(id)?.subject===s.subject?nfcOtpProofs.get(id)?.at:undefined,...(!local?{pushSessionKey:createHash('sha256').update(id).digest('hex')}:local.flow==='registration'&&sessionStore&&ops?.workerSession?{workerSessionCanUpgrade:true}:{}),sessionKey:createHash('sha256').update('timeax-hosted-session:nfc:v1:').update(id).digest('hex'),registrationAllowed:true,isActive}
    :{state:'anonymous'};
  })();
  resolvedRequests.set(request,pending);
  // A failed lookup must not poison the request for a later handler.
  pending.catch(()=>{if(resolvedRequests.get(request)===pending)resolvedRequests.delete(request)});
  return pending;
 };
 async function issueIdentitySession(identity,credential=null,prior=null,freshEmailOtp=false){
  purge();if(removedSubjects.has(identity.subject))throw Error('Account no longer exists');
  const id=randomBytes(32).toString('base64url');
  const keepWorkerProof=()=>{
   if(prior)leaderPasswordProofs.delete(prior);
   if(identity.leaderPasswordFresh===true&&leaderPasswordProofs.size<1000)leaderPasswordProofs.set(id,{subject:identity.subject,expiresAt:now()+ttl*1000});
   if(prior){workerProofs.delete(prior);nfcOtpProofs.delete(prior);}
   if(captureNfcOtpProof&&freshEmailOtp===true&&identity.flow==='login'&&nfcOtpProofs.size<1000){const at=now();nfcOtpProofs.set(id,{subject:identity.subject,at,until:at+300000});}
   if(ops?.workerPassword&&credential&&['login','registration'].includes(identity.flow)&&workerProofs.size<1000)
    workerProofs.set(id,{credential,expiresAt:now()+workerPasswordProofMs,busy:false,used:false});
  };
  if(sessionStore&&['login','password'].includes(identity.flow)){
   if(prior&&!sessions.has(prior))await sessionStore.delete(prior);
   await sessionStore.put(id,identity);
   if(prior)sessions.delete(prior);
   keepWorkerProof();
   return {id,maxAge:sessionMaxAge};
  }
  if(sessions.size>=1000&&!sessions.has(prior))throw Error('Session capacity reached');
  if(prior){if(!sessions.has(prior))await sessionStore?.delete(prior);sessions.delete(prior)}
  sessions.set(id,{...identity,credential,expiresAt:now()+ttl*1000});keepWorkerProof();return {id,maxAge:ttl};
 }
 let ops;
 const workerPasswordEligible=async identity=>!!ops?.workerPassword&&await onboardingStore.get(identity)===null&&await ops.workerPassword(identity)===true;
 const workerReauth={
  async actor(request){
   const actor=await resolve(request);
   return actor.state==='verified'&&await workerPasswordEligible(actor)&&await actor.isActive()?actor:null;
  },
  async save(request,credential,id){
   const actor=await this.actor(request);
   if(!actor||idFrom(request,name)!==id||actor.subject!==credential.subject||actor.email!==credential.email||request.signal.aborted)return false;
   const prior=workerProofs.get(id);
   if(prior?.busy||!prior&&workerProofs.size>=1000)return false;
   workerProofs.set(id,{credential,expiresAt:now()+workerPasswordProofMs,busy:false,used:false});
   return true;
  }
 };
 const auth=createPublicEmailRoutes({origin,provider,otpLength,tagKey:randomBytes(32),localLoopback,now,admitSend,
  retainPasswordSetup:onboardingStore!==null,retainWorkerPassword:()=>Boolean(ops?.workerPassword),maxSessionAge:sessionStore?sessionMaxAge:ttl,
  revokeResetSessions:sessionStore?.revokeSubject?async identity=>{
   await sessionStore.revokeSubject(identity.subject);sessionGeneration++;
   for(const [id,proof] of nfcOtpProofs)if(proof.subject===identity.subject)nfcOtpProofs.delete(id);
   for(const [id,s] of sessions)if(s.subject===identity.subject)sessions.delete(id);
   for(const [id,proof] of workerProofs)if(proof.credential.subject===identity.subject)workerProofs.delete(id);
   for(const [id,proof] of leaderPasswordProofs)if(proof.subject===identity.subject)leaderPasswordProofs.delete(id);
  }:undefined,
  allowNewWorkerIdentity:email=>ops?.provisioning?.hasPending(email)??false,prepareLeaderFirstLogin:onboardingStore?leaderAccess?.prepareFirstLogin:undefined,workerReauth,issueIdentitySession,readSessionId:request=>idFrom(request,name)
 });
 const onboarding=onboardingStore&&createAgencyOnboardingRoutes({origin,now,provider,store:onboardingStore,locationStore,branchSignupStore,
  readSession:async request=>{
   purge();const id=idFrom(request,name),s=sessions.get(id)??await sessionStore?.get(id);
   if(id&&s?.issuer===ISSUER&&s.expiresAt>now()&&!removedSubjects.has(s.subject))incidents?.actor(request,s.subject);
   return s;
  },
  issueSession:async (identity,request,completed=true,source)=>{
   const leaderPasswordFresh=source==='password-login'&&await leaderAccess?.pending(identity.email).catch(()=>false)===true;
   const issued=await issueIdentitySession({...identity,leaderPasswordFresh,flow:completed||leaderPasswordFresh?'password':'password-setup'},null,idFrom(request,name));
   return name+'='+issued.id+'; Max-Age='+issued.maxAge+'; Path=/; '+(localLoopback?'':'Secure; ')+'HttpOnly; SameSite=Strict';
  },
  isActive:async(request,session)=>{const id=idFrom(request,name);if(session.expiresAt<=now()||request.signal.aborted||removedSubjects.has(session.subject))return false;
   const local=sessions.get(id);if(local)return local===session;
   const stored=await sessionStore?.get(id);return stored?.subject===session.subject&&!request.signal.aborted},
  rotateOnComplete:Boolean(sessionStore),isWorkerAccount:identity=>ops?.workerPassword?.(identity)??false,getFactoryStore:()=>ops?.privateFactory??null,
 });
 const workspace=onboarding&&workspaceFactory?.(resolve);
 const productions=onboarding&&agencyProductionsFactory?.(resolve);
 const nipManagement=onboarding&&publicNipManagementFactory?.(resolve);
 const leaderProvisioning=onboarding&&leaderAccess?.handler(resolve);
 const factoryProfile=onboarding&&factoryProfileFactory?.(resolve);
 const billingProfile=billingProfileFactory?.(resolve);
 const enterpriseQuote=enterpriseQuoteFactory?.(resolve);
 const ownerPromoTest=!localLoopback?ownerPromoTestFactory?.(resolve):null;
 ops=onboarding&&agencyOperationsFactory?.(resolve);
 const assistant=createAssistantHandler({origin,resolveSession:resolve,env,fetchImpl:assistantFetch,now,supportRequests,
  callInternal:async(request,path,body)=>{
   const target=new URL(path,origin);
   const handler=target.pathname.startsWith('/api/workspace-access/')?workspace:ops?.find(target.pathname);
   if(!handler)return null;
   const headers=new Headers();
   for(const name of ['cookie','accept-language'])if(request.headers.get(name))headers.set(name,request.headers.get(name));
   headers.set('origin',origin);headers.set('sec-fetch-site','same-origin');headers.set('accept','application/json');
   if(body!==undefined)headers.set('content-type','application/json');
   return handler(new Request(target,{method:body===undefined?'GET':'POST',headers,
    ...(body===undefined?{}:{body:JSON.stringify(body)})}));
  }});
 const workerPassword=ops?.workerPassword&&createWorkerPasswordHandler({origin,now,provider,resolveSession:resolve,
  eligible:workerPasswordEligible,
  getProof:request=>workerProofs.get(idFrom(request,name))});
 const admin=accountAdminFactory?.((subject,operation)=>{
  sessionGeneration++;
  for(const [id,proof] of leaderPasswordProofs)if(proof.subject===subject)leaderPasswordProofs.delete(id);
  for(const [id,proof] of nfcOtpProofs)if(proof.subject===subject)nfcOtpProofs.delete(id);
  if(operation!=='sessions')removedSubjects.set(subject,now()+ttl*1000);
  for(const [id,proof] of workerProofs)if(proof.credential.subject===subject)workerProofs.delete(id);
  for(const [id,s] of sessions)if(s.issuer===ISSUER&&s.subject===subject)sessions.delete(id);
 },incidents,resolve,supportRequests);
 const push=pushService?.routes(resolve);
 async function promoteWorkerSession(request){
  if(request.method!=='POST')return reply(405,{error:'not-allowed'});
  if(request.headers.get('content-type')?.split(';')[0]!=='application/json'||request.headers.has('content-encoding'))return reply(400,{error:'invalid-request'});
  if(!sessionStore||!ops?.workerSession)return reply(503,{error:'service-unavailable'});
  const id=idFrom(request,name);
  if(!id)return reply(401,{error:'login'});
  try{
   let body;try{body=JSON.parse(await readBody(request,128))}catch{return reply(400,{error:'invalid-request'})}
   if(!body||Array.isArray(body)||typeof body!=='object'||Object.keys(body).length!==0||request.signal.aborted)return reply(400,{error:'invalid-request'});
   purge();const local=sessions.get(id);
   if(!local)return (await resolve(request)).state==='verified'?reply(204):reply(401,{error:'login'});
   if(local.flow!=='registration')return reply(403,{error:'worker-session-unavailable'});
   let upgrade=sessionUpgrades.get(id);
   if(!upgrade){
    upgrade=(async()=>{
     const actor=await resolve(request);
     if(actor.state!=='verified'||actor.workerSessionCanUpgrade!==true)return 401;
     if(await ops.workerSession(actor)!==true)return 403;
     if(!await actor.isActive())return 401;
     // This token is already random, first issued only after OTP verification.
     // Keep the same token and proof across upgrades and in-flight browser tabs.
     await sessionStore.put(id,{issuer:actor.issuer,subject:actor.subject,email:actor.email});
     if(sessions.get(id)!==local||local.expiresAt<=now()||removedSubjects.has(local.subject)){await sessionStore.delete(id);return 401}
     sessions.delete(id);
     return 204;
    })();
    sessionUpgrades.set(id,upgrade);
   }
   try{
    const status=await upgrade;
    return status===204?reply(204,undefined,{'Set-Cookie':cookie(id,sessionMaxAge)}):
     reply(status,{error:status===401?'login':'worker-session-unavailable'});
   }finally{if(sessionUpgrades.get(id)===upgrade)sessionUpgrades.delete(id)}
  }catch{return reply(503,{error:'service-unavailable'})}
 }
 const agency=createAgencyPendingHandler({origin,issuer:ISSUER,sessionResolver:resolve,store:pendingStore,now,localLoopback,publicOrigin:!localLoopback});
 const stationaryCalendar=!localLoopback?stationaryCalendarFactory?.(resolve):null;
 const stationaryAgency=!localLoopback?stationaryAgencyFactory?.(resolve):null;
 async function dispatch(request){
  const url=new URL(request.url),site=request.headers.get('sec-fetch-site'),from=request.headers.get('origin');
  if(stationaryCalendar?.matches(url.pathname))return stationaryCalendar.handle(request);
  if(stationaryAgency?.matches(url.pathname))return stationaryAgency.handle(request);
  if(!localLoopback&&url.pathname==='/hooks/before-user-created')return signupHook.handler(request);
  if(url.origin!==origin||url.search&&!isScopedReadQuery(request.method,url)||url.hash||site!==null&&site!=='same-origin'||(request.method==='POST'?from!==origin:from!==null&&from!==origin)){
   // A scoped cabinet read must never be denied silently before its handler.
   const scoped=url.pathname.match(/^\/api\/(team|timecards|payslips|factory-timecards)\/[0-9a-f-]+\/([a-z-]+)/);
   if(scoped)logDenied({lane:scoped[1]==='factory-timecards'?'factory-timecards':scoped[1],action:scoped[2],
    reason:url.search&&!isScopedReadQuery(request.method,url)?'query-not-allowed':'gateway-origin'});
   return reply(403,{error:'not-permitted'});
  }
  if(url.pathname===PUBLIC_NIP_PATH){incidents?.suppress(request);return publicNip?publicNip(request):reply(404,{error:'not-enabled'});}
  if(url.pathname===NIP_MANAGE_PATH){if(!nipManagement){incidents?.suppress(request);return reply(404,{error:'not-enabled'});}return nipManagement(request);}
  const service=onboarding?{selfService:true,agencyProductions:Boolean(productions),...(ops?{agencyOperations:[...(ops.enabled??[]),...(locationStore?.mode==='cabinet-sites'?['locationCabinetsOnly','locationSiteSelection']:locationStore?.mode==='cabinet-only'?['locationCabinetsOnly']:[])],workerSelfService:ops.workerSelfService===true,workerPassword:Boolean(workerPassword)}:{})}:{};
  if(url.pathname===endpoint){
   if(request.method!=='GET')return reply(405,{error:'not-allowed'});
   let s,renewed;
   try{
    s=await resolve(request);
    const id=idFrom(request,name);
    if(s.state==='verified'&&!sessions.has(id)&&sessionStore?.renew&&s.expiresAt-now()<=SESSION_RENEWAL_WINDOW_MS){
     const next=await sessionStore.renew(id);
     if(next?.subject===s.subject&&next.expiresAt>now()){
      s={...s,expiresAt:next.expiresAt};
      renewed=cookie(id,Math.floor((next.expiresAt-now())/1000));
     }else s={state:'anonymous'};
    }
   }catch{return reply(503,{error:'service-unavailable'})}
   if(s.state==='verified')return reply(200,{version:1,state:'verified',verified:true,...service,serverTime:new Date(now()).toISOString(),
    expiresAt:new Date(s.expiresAt).toISOString(),grants:[],workerSessionCanUpgrade:s.workerSessionCanUpgrade===true,capabilities:{login:false,verify:false,agencyRegistration:true,logout:true}},renewed?{'Set-Cookie':renewed}:{});
   const emailChallengeFlow=auth.challengeFlow(request);
   return reply(200,{version:1,state:emailChallengeFlow?'verification-required':'anonymous',otpLength,...service,...(emailChallengeFlow?{emailChallengeFlow}:{}),
    capabilities:{login:true,verify:!!emailChallengeFlow,agencyRegistration:false,logout:false}});
  }
  if(url.pathname===logout){
   if(request.method!=='POST')return reply(405,{error:'not-allowed'});
   const id=idFrom(request,name);
   try{if(id&&!sessions.has(id))await sessionStore?.delete(id)}catch{return reply(503,{error:'service-unavailable'})}
   sessions.delete(id);workerProofs.delete(id);leaderPasswordProofs.delete(id);nfcOtpProofs.delete(id);sessionGeneration++;
   return reply(204,undefined,{'Set-Cookie':name+cookieEnd});
  }
  if(url.pathname===workerSession)return promoteWorkerSession(request);
  if(url.pathname==='/api/web-push'){
   if(!push)incidents?.suppress(request);
   return push?push(request):reply(503,{error:'push-not-enabled'});
  }
  if(workerPassword&&url.pathname===WORKER_PASSWORD_PATH)return workerPassword(request);
  if(onboarding&&onboarding.matches(url.pathname))return onboarding.handler(request);
  if(workspace&&url.pathname.startsWith('/api/workspace-access/'))return workspace(request);
  if(productions&&url.pathname.startsWith('/api/factory-setup/'))return productions(request);
  if(enterpriseQuotePath(url.pathname)){if(!enterpriseQuote)incidents?.suppress(request);return enterpriseQuote?enterpriseQuote(request):reply(503,{error:'not-enabled'});}
  if(ownerPromoTestPath(url.pathname)){incidents?.suppress(request);return ownerPromoTest?ownerPromoTest(request):reply(404,{error:'not-found'});}
  if(billingProfilePath(url.pathname)){if(!billingProfile)incidents?.suppress(request);return billingProfile?billingProfile(request):reply(503,{error:'not-enabled'});}
  if(factoryProfilePath(url.pathname))return factoryProfile?factoryProfile(request):reply(503,{error:'not-enabled'});
  if(leaderAccessPath(url.pathname))return leaderProvisioning?leaderProvisioning(request):reply(404,{error:'not-enabled'});
  if(url.pathname===ASSISTANT_PATH||url.pathname===ASSISTANT_REPORT_PATH)return assistant(request);
  const operational=ops?.find(url.pathname);
  if(operational)return operational(request);
  if(url.pathname===ACCOUNT_ADMIN_ROUTE)return admin?admin(request):reply(503,{error:'admin-not-configured'});
  if(url.pathname==='/api/agency-registration')return agency(request);
  if(url.pathname.startsWith('/api/timeax/auth/public/'))return auth(request);
  incidents?.suppress(request); // Unsupported endpoints are not incidents.
  return reply(503,{error:'service-unavailable'});
 }
 function recordFailure(request,status,exception=false){
  try{return incidents?.capture(request,status,exception)??null}catch{return null}
 }
 return {isStationaryCalendarPath:stationaryCalendar?.matches,state:localLoopback?'local-email-auth':'public-email-auth',publicRegistrationEnabled:!!(onboarding&&workspace),
 startPush(){
  pushService?.start();
  if(incidents&&!journalTimer){journalTimer=setInterval(()=>incidents.maintenance(),60*60*1000);journalTimer.unref?.();}
 },
 stopPush(){pushService?.stop();if(journalTimer){clearInterval(journalTimer);journalTimer=null}},
 flushIncidents:()=>Promise.all([incidents?.flush(),supportRequests.flush()]),
 async handler(request){
  incidents?.begin(request);
  // Cabinet admission (fast 401 without a session cookie, per-session
  // rate limit) runs before any session resolution or database read.
  const admission=cabinetGate.enter(request,new URL(request.url).pathname);
  if(admission?.response)return admission.response;
  try{
   const response=await dispatch(request);
   if(response.status>=500){
    const id=recordFailure(request,response.status);
    if(id)try{response.headers.set('X-Timeax-Incident',id)}catch{/* response headers may be immutable */}
   }else if(response.status===200)try{incidents?.observeSuccess(request,response)}catch{/* diagnostics must not affect API requests */}
   return response;
  }catch(error){recordFailure(request,503,true);throw error}
  finally{admission?.release?.()}
 }};
}
const role='timeax_pending_registration_login';
export async function assembleLocalIdentityRuntime({origin,env=process.env}){
 const config={
  host:env.TIMEAX_LOCAL_DB_HOST, password:env.TIMEAX_LOCAL_PENDING_PASSWORD,ca:env.TIMEAX_LOCAL_DB_CA?.replaceAll('\\n','\n'),
  key:env.TIMEAX_LOCAL_SUPABASE_KEY??env.VITE_SUPABASE_PUBLISHABLE_KEY,otpLength:Number(env.TIMEAX_LOCAL_OTP_LENGTH??8),
  registrationSha:env.TIMEAX_LOCAL_REGISTRATION_SHA256,statusSha:env.TIMEAX_LOCAL_STATUS_SHA256
 };
 const pendingStore=await assembleScopedPendingStore(config);
 const provider=createPublicEmailProvider({publishableKey:config.key,otpLength:config.otpLength});
 return createLocalIdentityRuntime({origin,provider,pendingStore,otpLength:config.otpLength});
}
export async function assembleScopedPendingStore(config,{laneFactory=createScopedPgLane}={}){
 if(['host','password','ca','registrationSha','statusSha'].some(k=>typeof config[k]!=='string'||!config[k]))throw Error('Scoped registration config is incomplete');
 const statements=pendingStatements(role);
 const lane=laneFactory({host:config.host,password:config.password,ca:config.ca,role,namespace:'timeax_api',functions:[
  {signature:'timeax_api.request_agency_registration(text,text,text,text)',owner:'postgres',sha256:config.registrationSha},
  {signature:'timeax_api.my_agency_registration(text,text)',owner:'postgres',sha256:config.statusSha},
 ],statements:Object.values(statements)});
 await lane.preflight();
 return createPendingStore(lane,{role});
}
