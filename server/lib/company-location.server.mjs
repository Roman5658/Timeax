import {randomBytes} from 'node:crypto';
import {normalizePublicEmail,validNewPassword} from './public-email-provider.mjs';

export const LOCATION_ROLE='timeax_location_cabinet_login',LOCATION_RPC='timeax_api.company_location_invitation(text,text,text,jsonb)';
export const LOCATION_SQL='SELECT timeax_api.company_location_invitation($1::text,$2::text,$3::text,$4::jsonb) AS result';
export const LOCATION_PATH='/api/timeax/company/locations';
export const LOCATION_TERMS_VERSION='2026-11-27';
export const CABINET_ONLY_MODE='cabinet-only', CABINET_ONLY_SHA='156e94e259159aaf4a4b0a910d5c7f705240162c7fed32531566608b82360a6d';
export const CABINET_SITE_MODE='cabinet-sites', CABINET_SITE_SHA='ea4b397f18b97d944360453e831b7a38e9be6c8e9feb2bbb6ac0c74eeb2e1fb3';
const inviteOnly=new Set(['list','invite','preview','claim','revoke']);
const forSites=new Set([...inviteOnly,'visibility','worker-directory','worker-apply','worker-bound-sites']);
function licensed(mode,action){return mode===CABINET_SITE_MODE?forSites.has(action):inviteOnly.has(action)}

export function createLocationStore(lane,{mode}={}){
 const store=async (identity,action,input)=>{
  if(!licensed(mode,action))throw Object.assign(Error('Location action unavailable'),{code:'42501'});
  const reply=await lane.query(LOCATION_SQL,[identity.issuer,identity.subject,action,input]);
  const result=reply?.rows?.[0]?.result;
  if(reply?.rows?.length!==1||!result||typeof result!=='object'||Array.isArray(result))throw Error('Missing location result');
  return result;
 };
 return Object.freeze(Object.assign(store,{mode}));
}

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const id=v=>typeof v==='string'&&uuid.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const label=(v,max)=>typeof v==='string'&&[...v.trim()].length>=2&&[...v.trim()].length<=max&&!/[\p{Cc}\p{Cs}\p{Cf}]/u.test(v);
const token=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);

export async function locationAction(body,{identity,session,provider,isActive,store}){
 const action=body?.action,input=body?.input;
 if(!exact(body,['action','input']))return [400,{error:'invalid-request'}];
 if(!licensed(store.mode,action))return [404,{error:'not-enabled'}];
 if(!await isActive())return [401,{error:'valid-session-required'}];
 try{
  if(action==='invite'){
   const fields=['organizationId','label','city','postalCode','streetAddress','email'];
   if(!exact(input,fields)||!id(input.organizationId)||!label(input.label,120)||!label(input.city,100)||
    !label(input.streetAddress,180)||!/^\d{2}-\d{3}$/.test(input.postalCode??'')||!normalizePublicEmail(input.email))
    return [400,{error:'invalid-request'}];
   const secret=randomBytes(32).toString('hex');
   const result=await store(identity,action,{...input,email:normalizePublicEmail(input.email),token:secret});
   if(result.state!=='pending'||!id(result.id))throw Error('Unexpected invitation result');
   return [201,{...result,link:'/location-invite#invite='+secret}];
  }
  if(action==='worker-directory'||action==='worker-apply'||action==='worker-bound-sites'){
   const fields={'worker-directory':['kind','nip'],'worker-apply':['firstName','lastName','nip','organizationId','worksiteId'],
    'worker-bound-sites':['organizationId']}[action];
   const validName=v=>typeof v==='string'&&[...v.trim()].length>=1&&[...v.trim()].length<=80&&!/[@\p{Cc}\p{Cs}\p{Cf}]/u.test(v);
   if(!exact(input,fields)||(action!=='worker-bound-sites'&&(typeof input.nip!=='string'||!/^\d{10}$/.test(input.nip)))||
    (action!=='worker-directory'&&!id(input.organizationId))||(action==='worker-directory'&&!['agency','factory'].includes(input.kind))||
    (action==='worker-apply'&&(!id(input.worksiteId)||!validName(input.firstName)||!validName(input.lastName))))
     return [400,{error:'invalid-request'}];
   return [200,await store(identity,action,input)];
  }
  if(action==='list'||action==='revoke'||action==='visibility'){
   const fields={list:['organizationId'],revoke:['organizationId','id'],visibility:['organizationId','directoryVisible','workerApplicationsEnabled']}[action];
   if(!exact(input,fields)||!id(input.organizationId)||(action==='revoke'&&!id(input.id))||
    (action==='visibility'&&(typeof input.directoryVisible!=='boolean'||typeof input.workerApplicationsEnabled!=='boolean')))
    return [400,{error:'invalid-request'}];
   return [200,await store(identity,action,input)];
  }
  // Never place the bearer value in an HTTP path/query string.
  if(action!=='preview'&&action!=='claim')return [400,{error:'invalid-request'}];
  const passwordRequired=!['password','password-setup'].includes(session.flow)&&session.passwordSet!==true;
  if(passwordRequired&&(session.flow!=='registration'||!session.credential)){
   if((store.mode===CABINET_ONLY_MODE||store.mode===CABINET_SITE_MODE)&&session.flow==='login'&&exact(input,action==='claim'?['token','termsVersion']:['token'])&&token(input.token)
     &&(action!=='claim'||input.termsVersion===LOCATION_TERMS_VERSION)){
    const claimed=await store(identity,'preview',{token:input.token});
    if(claimed.state==='ready')return [200,claimed];
   }
   return [403,{error:'registration-required'}];
  }
  const keys=action==='preview'?['token']:['token','termsVersion',...(passwordRequired?['password']:[])];
  if(!exact(input,keys)||!token(input.token))return [400,{error:'invalid-request'}];
  if(action==='claim'&&input.termsVersion!==LOCATION_TERMS_VERSION)return [400,{error:'terms-required'}];
  if(action==='claim'&&passwordRequired&&!validNewPassword(input.password))return [400,{error:'invalid-password'}];
  if(action==='claim'&&session.finishing)return [409,{error:'setup-in-progress'}];
  if(action==='claim')session.finishing=true;
  try{
   const preview=await store(identity,'preview',{token:input.token});
   if(preview.state==='ready')return [200,preview];
   if(preview.state!=='details-required'||!['agency','factory'].includes(preview.kind))throw Error('Unexpected invitation preview');
   if(action==='preview')return [200,{...preview,passwordRequired}];
   if(!await isActive())return [401,{error:'valid-session-required'}];
   if(passwordRequired){
    if(await provider.setPassword(session.credential,input.password)!==true)return [409,{error:'password-not-set'}];
    session.passwordSet=true;session.credential=null;
   }
   if(!await isActive())return [401,{error:'valid-session-required'}];
   return [200,await store(identity,'claim',{token:input.token,termsVersion:LOCATION_TERMS_VERSION})];
  }finally{if(action==='claim')session.finishing=false}
 }catch(error){
  if(error?.code==='42501')return [403,{error:'location-unavailable'}];
  if(error?.code==='55000')return [409,{error:'location-activity-unresolved'}];
  if(error?.code==='23505')return [409,{error:'location-address-already-registered'}];
  if(['22023','23514','23502','22P02'].includes(error?.code))return [400,{error:'invalid-request'}];
  return [503,{error:'service-unavailable'}];
 }
}
