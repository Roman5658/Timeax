import {createHmac,randomBytes} from 'node:crypto';
import {createAbuseGate,publicRequestSource} from './public-abuse-gate.mjs';
import {ISSUER} from './provider-adapters.mjs';
import {normalizePublicEmail,validNewPassword} from './public-email-provider.mjs';
import {readBody} from './session-router.mjs';

const START='/api/timeax/auth/public/start',VERIFY='/api/timeax/auth/public/verify';
const RESET='/api/timeax/auth/public/password-reset/',RESET_START=RESET+'start',RESET_VERIFY=RESET+'verify',RESET_COMPLETE=RESET+'complete',RESET_CANCEL=RESET+'cancel';
const CHALLENGE='__Host-timeax-email-challenge',SESSION='__Host-timeax-email-identity';
const token=/^[A-Za-z0-9_-]{43}$/;
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const TTL=300_000,COOLDOWN=60_000,MAX_RECORDS=1_000,MAX_ATTEMPTS=5;
const cookie=(name,value='',seconds=0)=>name+'='+value+'; Max-Age='+seconds+'; Path=/; Secure; HttpOnly; SameSite=Strict';
function getChallenge(request,challengeName){
 const header=request.headers.get('cookie');
 if(!header||header.length>8192)return null;
 const matches=header.split(';').map(s=>s.trim()).filter(s=>s.startsWith(challengeName+'='));
 const id=matches.length===1?matches[0].slice(challengeName.length+1):'';
 return token.test(id)?id:null;
}
function respond(status,body,cookies=[],retryAfter){
 const headers=new Headers({'Cache-Control':'no-store, private','Content-Type':'application/json','Vary':'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
 if(retryAfter)headers.set('Retry-After',String(retryAfter));
 for(const value of cookies)headers.append('Set-Cookie',value);
 return new Response(JSON.stringify(body),{status,headers});
}
const denied=()=>respond(401,{error:'verification-failed'});

export const isPublicEmailRoute=path=>[START,VERIFY,RESET_START,RESET_VERIFY,RESET_COMPLETE,RESET_CANCEL].includes(path);

// Single-process challenge lane. A deployment must supply an independent send
// admission/abuse check and its own identity-only session issuer before enabling.
export function createPublicEmailRoutes({origin,provider,admitSend,issueIdentitySession,tagKey,otpLength,localLoopback=false,now=Date.now,retainPasswordSetup=false,retainWorkerPassword=()=>false,maxSessionAge=900,allowNewWorkerIdentity=null,prepareLeaderFirstLogin=null,readSessionId=()=>null,workerReauth=null,revokeResetSessions=null}){
 if(!(localLoopback?/^http:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}$/.test(origin):['https://timeax.pl','https://www.timeax.pl'].includes(origin))||![6,8].includes(otpLength)
  ||typeof provider?.requestCode!=='function'||typeof provider?.verifyCode!=='function'
  ||typeof admitSend!=='function'||typeof issueIdentitySession!=='function'
  ||!Buffer.isBuffer(tagKey)||tagKey.length<32)throw Error('Public email route configuration incomplete');
 const challengeName=localLoopback?'timeax-loopback-email-challenge':CHALLENGE,sessionName=localLoopback?'timeax-loopback-email-identity':SESSION;
 const resetName=localLoopback?'timeax-loopback-reset-challenge':'__Host-timeax-reset-challenge';
 const issueCookie=(...args)=>localLoopback?cookie(...args).replace('; Secure',''):cookie(...args);
 const challenges=new Map(),lastSend=new Map(),pattern=new RegExp('^[0-9]{'+otpLength+'}$');
 // The hard send limit stays 30/min. Verification has its own budget so
 // a send flood does not block already-issued challenges. Count expensive
 // work only after validation; block source floods before worker DB lookup.
 const startRequests=createAbuseGate({source:30,activeGlobal:16,activeSource:3,now});
 const startReaders=createAbuseGate({activeGlobal:16,activeSource:6,now});
 const verifyReaders=createAbuseGate({activeGlobal:16,activeSource:6,now});
 const sends=createAbuseGate({global:30,source:6,activeGlobal:6,activeSource:2,activeTarget:1,now});
 const verifies=createAbuseGate({global:60,source:20,target:10,activeGlobal:6,activeSource:2,activeTarget:1,now});
 const tag=email=>createHmac('sha256',tagKey).update(email).digest('hex');
 const clean=at=>{
  for(const [id,pending] of challenges)if(pending.expires<=at)challenges.delete(id);
  for(const [id,last] of lastSend)if(last+COOLDOWN<=at)lastSend.delete(id);
 };
 const handler=async request=>{
  try{
   const url=new URL(request.url);
   if(url.origin!==origin||url.username||url.password||url.search||url.hash||!isPublicEmailRoute(url.pathname))
    return respond(404,{error:'not-found'});
   if(request.method!=='POST')return respond(405,{error:'not-allowed'});
   const site=request.headers.get('sec-fetch-site');
   if(request.headers.get('origin')!==origin||site!==null&&site!=='same-origin')return respond(403,{error:'not-permitted'});
   if(request.signal.aborted)return respond(400,{error:'invalid-request'});
   const path=url.pathname,reset=path.startsWith(RESET),start=path===START||path===RESET_START;
   const challengeCookie=reset?resetName:challengeName;
   if(reset&&typeof provider.setPassword!=='function')return respond(503,{error:'service-unavailable'});
   const reader=(start?startReaders:verifyReaders).enter({source:publicRequestSource(request)});
   if(!reader.ok)return respond(429,{error:'try-later'},[],reader.retryAfter);
   let body;
   try{body=JSON.parse(await readBody(request,2048))}catch{return respond(400,{error:'invalid-request'})}finally{reader.release()}
   const leaderStart=path===RESET_START&&Object.hasOwn(body??{},'initialPassword');
   if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!== (path===START||leaderStart?2:path===RESET_CANCEL?0:1)
    ||leaderStart&&(!prepareLeaderFirstLogin||!validNewPassword(body.initialPassword)))
    return respond(400,{error:'invalid-request'});
   const at=now();clean(at);
   if(path===RESET_CANCEL){
    const id=getChallenge(request,resetName),challenge=challenges.get(id);
    if(challenge?.flow==='password-reset'&&!challenge.busy)challenges.delete(id);
    return respond(200,{status:'cancelled'},[issueCookie(resetName)]);
   }
   if(path===RESET_COMPLETE){
    if(!validNewPassword(body.password))return respond(400,{error:'invalid-password'});
    const id=getChallenge(request,resetName),challenge=challenges.get(id);
    if(challenge?.flow!=='password-reset'||!challenge.resetCredential||challenge.busy||challenge.expires<=now())return denied();
    if(challenge.initialTag&&challenge.initialTag===tag(JSON.stringify([challenge.email,body.password])))return respond(400,{error:'invalid-password'});
    // Consume before the provider write, including on a timeout.
    challenges.delete(id);
    let saved=false;
    try{
     // Revoke before the provider call so a fault cannot leave existing long-lived sessions active.
     await revokeResetSessions?.(challenge.resetCredential);
     saved=challenge.firstLeaderLogin
      ?await provider.setPassword(challenge.resetCredential,body.password,{verifyLogin:true})===true
      :await provider.setPassword(challenge.resetCredential,body.password)===true;
     // Catch sessions created while the password change was in flight.
     if(saved)await revokeResetSessions?.(challenge.resetCredential);
    }catch{return respond(503,{error:'service-unavailable'},[issueCookie(resetName)]);}
    if(!saved)return respond(409,{error:'password-not-set'},[issueCookie(resetName)]);
    if(!challenge.firstLeaderLogin)return respond(200,{status:'password-reset'},[issueCookie(resetName)]);
    try{
     if(request.signal.aborted)throw Error('Leader activation interrupted');
     // A confirmed OTP, valid new password, and the bound factory credential
     // are all required. The same RPC consumes the binding atomically.
     const activated=await challenge.firstLeaderLogin(challenge.resetCredential);
     const session=await issueIdentitySession({issuer:challenge.resetCredential.issuer,subject:challenge.resetCredential.subject,
      email:challenge.email,emailConfirmed:true,isAnonymous:false,flow:'password'});
     if(!token.test(session?.id??'')||!Number.isInteger(session?.maxAge)||session.maxAge<1||session.maxAge>maxSessionAge)
      throw Error('Leader session unavailable');
     return respond(200,{status:'password-reset',leaderActivated:activated},
      [issueCookie(sessionName,session.id,session.maxAge),issueCookie(resetName)]);
    }catch{
     // A personal password may already be saved. Do not retry the write or
     // grant a session after a missing, expired, or revoked factory binding.
     return respond(409,{error:'leader-activation-incomplete'},[issueCookie(resetName)]);
    }
   }
   if(start){
    const flow=reset?'password-reset':body.flow,reauth=flow==='worker-password';
    const source=publicRequestSource(request),startPermit=startRequests.enter({source});
    if(!startPermit.ok)return respond(429,{error:'try-later'},[],startPermit.retryAfter);
    try{
    if(reauth&&(body.email!==''||!workerReauth))return respond(400,{error:'invalid-request'});
    const actor=reauth?await workerReauth.actor(request):null;
    if(reauth&&!actor)return respond(401,{error:'valid-session-required'});
    const email=normalizePublicEmail(reauth?actor.email:body.email);
    if(!email||(!reset&&!['login','registration','worker-password'].includes(flow)))return respond(400,{error:'invalid-request'});
    const previous=getChallenge(request,challengeCookie),previousChallenge=challenges.get(previous);
    const key=tag(email);
    if(lastSend.has(key))return respond(reauth?429:202,reauth?{error:'try-later'}:{status:'accepted'});
    if(challenges.size>=MAX_RECORDS)return respond(429,{error:'try-later'},[],60);
    const sendPermit=sends.enter({source,target:key});
    if(!sendPermit.ok)return respond(429,{error:'try-later'},[],sendPermit.retryAfter);
    try{
    if(await admitSend({request,flow,emailTag:key,email})!==true)return respond(429,{error:'try-later'},[],60);
    // Recheck after awaiting admission so parallel sends cannot share one slot.
    const startedAt=now();clean(startedAt);
    if(request.signal.aborted)return respond(400,{error:'invalid-request'});
    if(lastSend.has(key))return respond(reauth?429:202,reauth?{error:'try-later'}:{status:'accepted'});
    if(challenges.size>=MAX_RECORDS)return respond(429,{error:'try-later'},[],60);
    if(previousChallenge&&!previousChallenge.busy&&(previousChallenge.flow==='password-reset')===reset)challenges.delete(previous);
    const id=randomBytes(32).toString('base64url');
    const challenge={email,flow,...(leaderStart?{initialTag:tag(JSON.stringify([email,body.initialPassword]))}:{}),...(reauth?{sessionId:readSessionId(request),subject:actor.subject}:{}),expires:startedAt+TTL,attempts:0,busy:false,acknowledged:false};
    challenges.set(id,challenge);lastSend.set(key,startedAt);
    // Return the same external status for provider accept/deny; never claim delivery.
    try{
     let providerFlow=reauth||reset?'login':flow;
     if(flow==='login'&&allowNewWorkerIdentity){
      const isPrepared=await Promise.resolve().then(()=>allowNewWorkerIdentity(email)).catch(()=>false);
      if(isPrepared===true)providerFlow='registration';
     }
     // A factory prepares only an email-bound activation. The existing email
     // verification is the only path that can create a personal login here.
     if(leaderStart)challenge.firstLeaderLogin=await prepareLeaderFirstLogin(email,body.initialPassword);
     if((!leaderStart||typeof challenge.firstLeaderLogin==='function')&&!request.signal.aborted&&challenges.get(id)===challenge&&challenge.expires>now()){
      challenge.acknowledged=await (leaderStart?provider.requestLeaderSetupCode?.(email):provider.requestCode(email,providerFlow))===true;
     }
    }catch{}
    return respond(202,{status:'accepted'},[issueCookie(challengeCookie,id,TTL/1000)]);
    }finally{sendPermit.release()}
    }finally{startPermit.release()}
   }
   if(typeof body.code!=='string'||!pattern.test(body.code))return respond(400,{error:'invalid-request'});
   const id=getChallenge(request,challengeCookie),challenge=challenges.get(id);
   if(!challenge||challenge.busy||!challenge.acknowledged||challenge.attempts>=MAX_ATTEMPTS||challenge.resetCredential||
    (challenge.flow==='password-reset')!==reset)return denied();
   const permit=verifies.enter({source:publicRequestSource(request),target:tag(challenge.email)});
   if(!permit.ok)return respond(429,{error:'try-later'},[],permit.retryAfter);
   challenge.attempts++;challenge.busy=true;
   try{
    const reauth=challenge.flow==='worker-password';
    if(reauth){
     const actor=await workerReauth?.actor(request);
     if(!actor||actor.subject!==challenge.subject||actor.email!==challenge.email||readSessionId(request)!==challenge.sessionId)return denied();
    }
    const setup=retainPasswordSetup&&challenge.flow==='registration';
    const workerSetup=reauth||challenge.flow==='login'&&retainWorkerPassword()===true;
    const identity=await provider.verifyCode(challenge.email,body.code,...(reset||setup||workerSetup?[{forPasswordSetup:true}]:[]));
    if(!identity||identity.issuer!==ISSUER||typeof identity.subject!=='string'||!uuid.test(identity.subject)
     ||identity.subject==='00000000-0000-0000-0000-000000000000'||identity.emailConfirmed!==true||identity.isAnonymous!==false
     ||challenges.get(id)!==challenge||challenge.expires<=now()||request.signal.aborted)return denied();
    if(reset){
     if(normalizePublicEmail(identity.email)!==challenge.email)return denied();
     challenges.delete(id);
     const proofId=randomBytes(32).toString('base64url');
     challenges.set(proofId,{email:challenge.email,flow:challenge.flow,initialTag:challenge.initialTag,firstLeaderLogin:challenge.firstLeaderLogin,resetCredential:identity,expires:now()+TTL,busy:false});
     return respond(200,{status:'email-verified'},[issueCookie(resetName,proofId,TTL/1000)]);
    }
    challenges.delete(id);
    if(reauth){
     if(identity.subject!==challenge.subject||!await workerReauth.save(request,identity,challenge.sessionId))return denied();
     return respond(200,{status:'email-verified'},[issueCookie(challengeName)]);
    }
    const session=await issueIdentitySession({issuer:identity.issuer,subject:identity.subject,
     email:challenge.email,emailConfirmed:true,isAnonymous:false,flow:challenge.flow},setup||workerSetup?identity:null,readSessionId(request),challenge.flow==='login');
    if(!token.test(session?.id??'')||!Number.isInteger(session?.maxAge)||session.maxAge<1||session.maxAge>maxSessionAge)
     return respond(503,{error:'service-unavailable'});
    return respond(200,{status:'email-verified'},[issueCookie(sessionName,session.id,session.maxAge),issueCookie(challengeName)]);
   }finally{challenge.busy=false;permit.release()}
  }catch{return respond(503,{error:'service-unavailable'})}
 };
 return Object.assign(handler,{hasChallenge(request){clean(now());const challenge=challenges.get(getChallenge(request,challengeName));return Boolean(challenge&&challenge.flow!=='password-reset')},
  challengeFlow(request){clean(now());const flow=challenges.get(getChallenge(request,challengeName))?.flow;return flow==='worker-password'||flow==='password-reset'?undefined:flow}});
}
