import {createAbuseGate,publicRequestSource} from './public-abuse-gate.mjs';
import {ISSUER} from './provider-adapters.mjs';
import {normalizePublicEmail,validPasswordInput,validNewPassword} from './public-email-provider.mjs';
import {readBody} from './session-router.mjs';
import {LOCATION_PATH,locationAction} from './company-location.server.mjs';

const login='/api/timeax/auth/public/password',setup='/api/timeax/agency/setup',factorySetup='/api/timeax/factory/setup';
const registrationTermsVersion='2026-11-27';
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const validId=id=>typeof id==='string'&&uuid.test(id)&&id!=='00000000-0000-0000-0000-000000000000';
const weights=[6,5,7,2,3,4,5,6,7];
const goodNip=n=>/^\d{10}$/.test(n)&&! /^(\d)\1{9}$/.test(n)&&weights.reduce((sum,w,i)=>sum+w*Number(n[i]),0)%11===Number(n[9]);
const respond=(status,body,cookie,retryAfter)=>Response.json(body,{status,headers:{
 'Cache-Control':'private, no-store',Vary:'Cookie','X-Content-Type-Options':'nosniff',...(retryAfter?{'Retry-After':String(retryAfter)}:{}),...(cookie?{'Set-Cookie':cookie}:{})}});
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const identityOf=s=>s&&s.issuer===ISSUER&&validId(s.subject)&&s.emailConfirmed===true&&s.isAnonymous===false?
 {issuer:s.issuer,subject:s.subject}:null;

// Only compose this with a role-pinned store and after workspace routing is ready.
// OTP setup credentials stay server-side; normal login OTPs cannot set a password.
export function createAgencyOnboardingRoutes({origin,provider,store,readSession,issueSession,isActive,rotateOnComplete=false,isWorkerAccount=()=>false,getFactoryStore=()=>null,locationStore=null,branchSignupStore=null,now=Date.now}){
 if(![provider?.passwordLogin,provider?.setPassword,store?.get,store?.create,readSession,issueSession,isActive].every(f=>typeof f==='function'))
  throw Error('Incomplete agency onboarding configuration');
 // Password and authenticated company setup have independent hard ceilings.
 const passwords=createAbuseGate({global:60,source:20,target:6,activeGlobal:8,activeSource:6,activeTarget:1,now});
 const passwordReaders=createAbuseGate({activeGlobal:32,activeSource:12,now});
 const companyActions=createAbuseGate({global:30,target:6,now});
 const admitCompany=target=>{const permit=companyActions.enter({target});if(permit.ok)permit.release();return permit;};
 const matches=path=>path===login||path===setup||path===factorySetup||Boolean(locationStore)&&path===LOCATION_PATH;
 return {matches,async handler(request){
  try{
   const url=new URL(request.url),path=url.pathname,post=request.method==='POST',from=request.headers.get('origin');
   const site=request.headers.get('sec-fetch-site');
   if(url.origin!==origin||url.search||url.hash||!matches(path)||request.signal.aborted||
    (post?from!==origin:from!==null&&from!==origin)||site!==null&&site!=='same-origin')
    return respond(403,{error:'not-permitted'});
   if(path===login){
    if(!post)return respond(405,{error:'not-allowed'});
    const source=publicRequestSource(request),reader=passwordReaders.enter({source});
    if(!reader.ok)return respond(429,{error:'try-later'},undefined,reader.retryAfter);
    let body;try{body=JSON.parse(await readBody(request,2048))}catch{}finally{reader.release()}
    if(!exact(body,['email','password'])||!validPasswordInput(body.password))
     return respond(400,{error:'invalid-request'});
    const email=normalizePublicEmail(body.email);
    if(!email)return respond(400,{error:'invalid-request'});
    const permit=passwords.enter({source,target:email});
    if(!permit.ok)return respond(429,{error:'try-later'},undefined,permit.retryAfter);
    let verified=false;
    try{
    const identity=await provider.passwordLogin(email,body.password);
    verified=Boolean(identityOf(identity));
    if(!verified||request.signal.aborted)return respond(401,{error:'invalid-credentials'});
    const organizationId=await store.get(identityOf(identity));
    if(organizationId!==null&&!validId(organizationId))throw Error('Invalid workspace response');
    let completed=Boolean(organizationId)||await isWorkerAccount(identityOf(identity))===true;
    if(!completed){try{completed=validId(await getFactoryStore()?.get(identityOf(identity)));}catch{/* optional factory lookup must not block password login */}}
    if(request.signal.aborted)return respond(400,{error:'invalid-request'});
    return respond(200,{state:organizationId?'ready':'details-required',organizationId},await issueSession(identity,request,completed,'password-login'));
    }finally{permit.release({refundSource:verified})}
   }
   if(!['GET','POST'].includes(request.method))return respond(405,{error:'not-allowed'});
   const session=await readSession(request),identity=identityOf(session);
   if(!identity||!await isActive(request,session))return respond(401,{error:'valid-session-required'});
   if(path===LOCATION_PATH){
    if(!post)return respond(405,{error:'not-allowed'});
    if(request.headers.get('content-type')?.split(';')[0]!=='application/json'||request.headers.has('content-encoding'))
     return respond(400,{error:'invalid-request'});
    const permit=admitCompany('location:'+identity.subject);
    if(!permit.ok)return respond(429,{error:'try-later'},undefined,permit.retryAfter);
    let body;try{body=JSON.parse(await readBody(request,2048))}catch{}
    const [status,result]=await locationAction(body,{identity,session,provider,store:locationStore,isActive:()=>isActive(request,session)});
    if(!await isActive(request,session))return respond(401,{error:'valid-session-required'});
    const cookie=body?.action==='claim'&&status===200&&result.state==='ready'&&validId(result.organizationId)&&rotateOnComplete
      ?await issueSession(session,request):undefined;
    return respond(status,result,cookie);
   }
   const factory=path===factorySetup,target=factory?getFactoryStore():store;
   if(!target)return respond(503,{error:'service-unavailable'});
   const old=await target.get(identity);
   if(factory&&old===undefined)return respond(503,{error:'service-unavailable'});
   if(!await isActive(request,session))return respond(401,{error:'valid-session-required'});
   if(old!==null){
    if(!validId(old))throw Error('Invalid workspace response');
    return respond(200,{state:'ready',organizationId:old});
   }
   const passwordRequired=!['password','password-setup'].includes(session.flow)&&session.passwordSet!==true;
   if(passwordRequired&&(session.flow!=='registration'||!session.credential))return respond(403,{error:'registration-required'});
   if(!post)return respond(200,{state:'details-required',passwordRequired});
   if(branchSignupStore){const permit=admitCompany('company-setup:'+identity.subject);
    if(!permit.ok)return respond(429,{error:'try-later'},undefined,permit.retryAfter);}
   if(session.finishing)return respond(409,{error:'setup-in-progress'});
   session.finishing=true;
   try{
    let body;try{body=JSON.parse(await readBody(request,2048))}catch{}
    if(body?.termsVersion!==registrationTermsVersion)return respond(400,{error:'terms-required'});
    const address=body?.locationAddress,branch=address!==undefined;
    if(branch&&(!branchSignupStore||!exact(address,['city','postalCode','streetAddress'])))return respond(400,{error:'invalid-request'});
    const name=factory?'factoryName':'agencyName',fields=[name,'nip','termsVersion',...(factory?['siteName']:[]),...(branch?['locationAddress']:[]),...(passwordRequired?['password']:[])];
    if(!exact(body,fields)||typeof body[name]!=='string'||typeof body.nip!=='string'||factory&&typeof body.siteName!=='string')
     return respond(400,{error:'invalid-request'});
    const organizationName=body[name].trim(),nip=body.nip.trim().replace(/[ -]/g,''),siteName=factory?body.siteName.trim():'';
    const validName=v=>[...v].length>=2&&[...v].length<=120&&!/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(v);
    if(!validName(organizationName)||factory&&!validName(siteName))
     return respond(400,{error:'invalid-name'});
    if(!goodNip(nip))return respond(400,{error:'invalid-nip'});
    const validAddress=(x,limit)=>typeof x==='string'&&[...x.trim()].length>=2&&[...x.trim()].length<=limit&&!/[\p{Cc}\p{Cs}\p{Cf}]/u.test(x);
    if(branch&&(!validAddress(address.city,100)||!validAddress(address.streetAddress,180)||!/^\d{2}-?\d{3}$/.test(address.postalCode?.trim()??'')))
     return respond(400,{error:'location-invalid-address'});

    if(!await isActive(request,session))return respond(401,{error:'valid-session-required'});
    if(passwordRequired){
     if(!validNewPassword(body.password))return respond(400,{error:'invalid-password'});
     if(await provider.setPassword(session.credential,body.password)!==true)return respond(409,{error:'password-not-set'});
     session.passwordSet=true;session.credential=null;
    }
    if(!await isActive(request,session))return respond(401,{error:'valid-session-required'});
    let organizationId;
    try{
     if(branch){
      const zip=address.postalCode.trim().replace('-','');
      organizationId=await branchSignupStore(identity,{kind:factory?'factory':'agency',name:organizationName,nip,siteName:factory?siteName:organizationName,termsVersion:registrationTermsVersion,city:address.city.trim(),postalCode:zip.slice(0,2)+'-'+zip.slice(2),streetAddress:address.streetAddress.trim()});
     }else organizationId=await target.create(identity,factory?{name:organizationName,nip,siteName,termsVersion:registrationTermsVersion}:{agencyName:organizationName,nip,termsVersion:registrationTermsVersion});
    }catch(error){
     if(error?.code==='23505'&&error.constraint==='company_nip_registry_pkey')
      return respond(409,{error:branchSignupStore?'location-address-required':'nip-already-registered'});
     if(branch&&error?.code==='23505'&&error.constraint==='location_address_already_registered')
      return respond(409,{error:'location-address-already-registered'});
     if(branch&&error?.code==='42501')return respond(403,{error:'location-unavailable'});
     throw error;
    }
    if(!validId(organizationId))throw Error('Invalid workspace response');
    if(!await isActive(request,session))return respond(401,{error:'valid-session-required'});
    return respond(200,{state:'ready',organizationId},rotateOnComplete?await issueSession(session,request):undefined);
   }finally{session.finishing=false}
  }catch{return respond(503,{error:'service-unavailable'})}
 }};
}
