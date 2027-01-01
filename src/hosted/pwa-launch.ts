import {createWorkingRegistrationClient,isEmailIdentityOrigin,type CabinetFeatures} from "../modules/auth/registration/contract/registration-client.ts";

import {parseWorkspaceAccess,type WorkspaceAccess} from "./workspace-access.ts";

export const installedAppPath="/app";
type LaunchLocation=Pick<Location,"pathname"|"search"|"hash">;
export type InstalledLaunch="app"|"home-icon"|"browser-entry";
type LaunchResult={state:"workspace";path:`/workspace/${string}`}|{state:"unavailable"}|{state:"landing"}|{state:"profile";path:"/account"};

export function installedLaunch(location:LaunchLocation,origin:string,standalone:boolean):InstalledLaunch|undefined{
 if(!isEmailIdentityOrigin(origin)||location.search||location.hash)return undefined;
 if(location.pathname===installedAppPath||location.pathname===installedAppPath+"/")return "app";
 if(standalone&&(location.pathname==="/"||location.pathname==="/login"))return "home-icon";
}

/** Ordinary web visits may resume on the public entry, not on intentional auth flows. */
export function browserEntryLaunch(location:LaunchLocation&{state?:unknown},origin:string):"browser-entry"|undefined{
 if(!isEmailIdentityOrigin(origin)||location.search||location.hash||location.state!=null)return undefined;
 if(location.pathname==="/"||location.pathname==="/login")return "browser-entry";
}

/** The landing page renders immediately; the session check runs behind it.
 * Auto-resume only when it answers fast and the visitor has not started
 * using the page — otherwise offer the cabinet with a banner instead of
 * yanking the page away, and drop the offer once they leave the entry. */
export const browserResumeGraceMs=2_500;
export function browserResumeAction({elapsedMs,interacted,pathname}:{elapsedMs:number;interacted:boolean;pathname:string}):"navigate"|"banner"|"drop"{
 if(pathname!=="/"&&pathname!=="/login")return "drop";
 return !interacted&&elapsedMs<=browserResumeGraceMs?"navigate":"banner";
}

export async function checkInstalledLaunch(origin:string,transport:typeof fetch,signal:AbortSignal,_launch:InstalledLaunch,onWorkspace?:(path:string,features:CabinetFeatures,access?:WorkspaceAccess)=>void,hint?:WorkspaceHint,onVerified?:()=>void):Promise<LaunchResult>{
 try{
  if(!isEmailIdentityOrigin(origin)||signal.aborted)return {state:"unavailable"};
  const context=await createWorkingRegistrationClient(origin,transport,"existing").context(signal);
  if(!context||signal.aborted)return {state:"unavailable"};
  if(context.state==="verified"){
   onVerified?.();
   const resume=(path:`/workspace/${string}`,access?:WorkspaceAccess):LaunchResult=>{
    if(context.cabinet)onWorkspace?.(path,context.cabinet,...(access?[access] as const:[]));
    return {state:"workspace",path};
   };
   if(context.selfService){
    // Session-local destination hint, never a cached authorization or private response.
    if(context.cabinet&&hint&&org(hint.organizationId)&&org(hint.membershipId)){
     const path=`/workspace/${hint.organizationId}` as const;
     const accessResult=await launchRead(origin,'/api/workspace-access/'+hint.organizationId,transport,AbortSignal.any([signal,AbortSignal.timeout(3500)]));
     if(signal.aborted)return {state:"unavailable"};
     const access=accessResult?.status===200?parseWorkspaceAccess(accessResult.data,hint.organizationId):null;
     if(access&&access.membership.id===hint.membershipId)return resume(path,access);
    }
    const desk='/api/timeax/agency/setup';
    const members='/api/worker-enrollment/context';
    const agencyRead=launchRead(origin,desk,transport,signal);
    const memberRead=context.workerSelfService?launchRead(origin,members,transport,signal):undefined;
    const agency=await agencyRead;
    if(signal.aborted)return {state:"unavailable"};
    const own=object(agency?.data);
    if(agency?.status===200&&own?.state==='ready'&&org(own.organizationId))
     return resume(`/workspace/${own.organizationId}`);
    const memberResult=await memberRead;
    if(signal.aborted)return {state:"unavailable"};
    const path=installedWorkspace(agency,memberResult);
    if(path)return resume(path);
    // A failed lookup is not evidence that the worker has no cabinet.
    // Keep retries on the existing loading path instead of opening the archive.
    if(retryableLaunchRead(agency)||context.workerSelfService&&retryableLaunchRead(memberResult))
     return {state:"unavailable"};
   }
   return {state:"profile",path:"/account"};
  }
  // The icon is not an explicit request to sign in or to resume an OTP challenge.
  return {state:"landing"};
 }catch{return {state:"unavailable"};}
}


type LaunchRead={status:number;data:unknown};
function retryableLaunchRead(read:LaunchRead|undefined){
 return !read||read.status===408||read.status===429||read.status>=500;
}
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const org=(value:unknown):value is string=>typeof value==='string'&&uuid.test(value)&&value!=='00000000-0000-0000-0000-000000000000';
export type WorkspaceHint={organizationId:string;membershipId:string};
const hintKey="timeax:installed-workspace-hint:v1";
export function readWorkspaceHint(storage:Pick<Storage,"getItem">):WorkspaceHint|undefined{
 try{const item=JSON.parse(storage.getItem(hintKey)??"null");
  if(org(item?.organizationId)&&org(item?.membershipId)&&Number.isFinite(item.at)&&item.at<=Date.now()&&Date.now()-item.at<86_400_000)return {organizationId:item.organizationId,membershipId:item.membershipId};
 }catch{/* Storage is optional. */}
}
export function writeWorkspaceHint(storage:Pick<Storage,"setItem"|"removeItem">,hint?:WorkspaceHint){
 try{if(hint&&org(hint.organizationId)&&org(hint.membershipId))storage.setItem(hintKey,JSON.stringify({organizationId:hint.organizationId,membershipId:hint.membershipId,at:Date.now()}));else storage.removeItem(hintKey);}catch{/* Storage is optional. */}
}
// A short-lived routing hint can survive a Web App/browser relaunch. It is not
// authentication, an access grant, a workspace payload or an offline record.
// Bind it to the existing device account epoch; the server must still verify
// active session, organization AND exact membership as in checkInstalledLaunch.
const rememberedKey="timeax:remembered-workspace-hint:v1";
export function readRememberedWorkspaceHint(storage:Pick<Storage,"getItem"|"removeItem">,epoch:string|undefined,now=Date.now()):WorkspaceHint|undefined{
 try{
  const item=JSON.parse(storage.getItem(rememberedKey)??"null");
  if(org(epoch)&&item?.epoch===epoch&&org(item.organizationId)&&org(item.membershipId)&&Number.isFinite(item.at)&&item.at<=now&&now-item.at<86_400_000)
   return {organizationId:item.organizationId,membershipId:item.membershipId};
  storage.removeItem(rememberedKey);
 }catch{/* Storage is optional. */}
}
export function writeRememberedWorkspaceHint(storage:Pick<Storage,"setItem"|"removeItem">,epoch:string|undefined,hint?:WorkspaceHint,now=Date.now()){
 try{
  if(org(epoch)&&hint&&org(hint.organizationId)&&org(hint.membershipId))
   storage.setItem(rememberedKey,JSON.stringify({organizationId:hint.organizationId,membershipId:hint.membershipId,epoch,at:now}));
  else storage.removeItem(rememberedKey);
 }catch{/* Storage is optional. */}
}
const object=(value:unknown)=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
async function launchRead(origin:string,path:string,transport:typeof fetch,signal:AbortSignal):Promise<LaunchRead|undefined>{
 try{
  const url=origin+path,r=await transport(url,{method:'GET',signal,credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{Accept:'application/json'}});
  if(signal.aborted||r.redirected||r.url!==url||r.headers.get('content-type')?.split(';')[0].trim()!=='application/json'||
   !r.headers.get('cache-control')?.split(',').some(token=>token.trim().toLowerCase()==='no-store'))return;
  return {status:r.status,data:await r.json()};
 }catch{return undefined;}
}
function installedWorkspace(agency:LaunchRead|undefined,memberResult:LaunchRead|undefined):`/workspace/${string}`|undefined{
 if(!agency)return;
 const own=object(agency.data);

 if(!(agency.status===403&&own?.error==='registration-required'||agency.status===200&&own?.state==='details-required'))return;
 if(memberResult?.status!==200)return;
 const body=object(memberResult.data);
 if(body?.state!=='verified'||!Array.isArray(body.memberships)||body.memberships.length!==1)return;
 const item=object(body.memberships[0]);
 if(!item||!org(item.organizationId)||!org(item.membershipId))return;
 const roles=item.kind==='agency'?['worker','accountant']:item.kind==='factory'?['worker','team_leader','factory_admin']:[];
 if(typeof item.role!=='string'||!roles.includes(item.role))return;
 return `/workspace/${item.organizationId}`;
}
