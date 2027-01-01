import {loadHostedCabinetModule} from "./load-hosted-cabinet";
import {HostedLoading} from "./HostedLoading";
import {useEffect,useState,type ReactNode} from "react";
import {useLocation,useNavigate} from "react-router-dom";
import {useTranslation} from "react-i18next";
import brandLogo from "../components/timeax-brand.webp";
import {browserEntryLaunch,checkInstalledLaunch,installedLaunch,readWorkspaceHint,writeWorkspaceHint,readRememberedWorkspaceHint,writeRememberedWorkspaceHint,type WorkspaceHint} from "./pwa-launch";
import {cacheEpoch} from "./worker-month-cache";
import {LaunchCabinetFeatures} from "./launch-cabinet-features";
import type {CabinetFeatures} from "../modules/auth/registration/contract/registration-client";

import type {WorkspaceAccess} from "./workspace-access";

import {browserStartupTiming,retryInstalledStartup} from "./retry-installed-startup";
function isStandalone(){
 // Safari's install mode is also exposed by navigator.standalone on iOS.
 return window.matchMedia("(display-mode: standalone)").matches||(navigator as Navigator&{standalone?:boolean}).standalone===true;
}

/** Home Screen and plain browser entry points resume here.
 * Password reauthentication, invitation and workspace deep links stay on their own routes. */
export function InstalledAppResume({children}:{children:ReactNode}){
 const location=useLocation(),navigate=useNavigate(),{t}=useTranslation();
 const [initialIconPath,setInitialIconPath]=useState(()=>installedLaunch(location,window.location.origin,isStandalone())==="home-icon"?location.pathname:undefined);
 const [browserChecked,setBrowserChecked]=useState(false);
 const browserEntry=browserEntryLaunch(location,window.location.origin);
 const launch=installedLaunch(location,window.location.origin,initialIconPath===location.pathname)??(!browserChecked?browserEntry:undefined);
 useEffect(()=>{if(!browserEntry&&!launch)setBrowserChecked(false);},[browserEntry,launch]);
 const [handoff,setHandoff]=useState<{token:string;path:string;features:CabinetFeatures;access?:WorkspaceAccess}>();
 useEffect(()=>{
  if(!launch&&handoff&&location.state?.timeaxResume!==handoff.token)setHandoff(undefined);
 },[handoff,launch,location.state]);
 const [attempt,setAttempt]=useState(0),[unavailable,setUnavailable]=useState(false),[verified,setVerified]=useState(false),[reconnecting,setReconnecting]=useState(false);
 useEffect(()=>{
  if(!launch){setUnavailable(false);return;}
  setVerified(false);setReconnecting(false);
  // Download code while resolving the session; do not read or expose workspace data here.
  void loadHostedCabinetModule().catch(()=>{});
  const controller=new AbortController();
  let features:CabinetFeatures|undefined,access:WorkspaceAccess|undefined,hint:WorkspaceHint|undefined;
  try{hint=readWorkspaceHint(window.sessionStorage)}catch{/* Optional hint. */}
  if(!hint)try{hint=readRememberedWorkspaceHint(window.localStorage,cacheEpoch())}catch{/* Optional remembered route. */}
  let reads=0;
  const checking=retryInstalledStartup(signal=>{
   // Only the visual milestone is retained; every attempt still validates the session.
   if(reads++>0)setReconnecting(true);
   return checkInstalledLaunch(window.location.origin,window.fetch.bind(window),signal,launch,(_,value,verifiedAccess)=>{features=value;access=verifiedAccess;},hint,()=>{if(!controller.signal.aborted&&!signal.aborted){setVerified(true);setReconnecting(false)}});
  },controller.signal,
   launch==="browser-entry"?browserStartupTiming:undefined);
  void checking.then(result=>{
   if(controller.signal.aborted)return;
   if(launch==="browser-entry"){
    // Bounded retries on the public site; keep sign-in and the landing page usable if the check still fails.
    setBrowserChecked(true);
    if(result.state==="unavailable")return;
   }else if(result.state==="unavailable"){setUnavailable(true);return;}
   else setBrowserChecked(true);
   if(result.state!=="workspace"){
    try{writeWorkspaceHint(window.sessionStorage)}catch{/* Optional hint. */}
    try{writeRememberedWorkspaceHint(window.localStorage,cacheEpoch())}catch{/* Optional remembered route. */}
   }
   setInitialIconPath(undefined);
   if(result.state==="workspace"||result.state==="profile"){
    // The workspace still verifies current access before showing any private data.
    if(result.state==="workspace"&&features){
     const token=location.key+":"+attempt;
     setHandoff({token,path:result.path,features,access});
     navigate(result.path,{replace:true,state:{timeaxResume:token}});
    }else navigate(result.path,{replace:true});
   }else if(launch!=="browser-entry"&&location.pathname!=="/")navigate("/",{replace:true});
  });
  return()=>controller.abort();
 },[attempt,launch,navigate,location.key,location.pathname]);
 // A route change during verification cancels this launch, even if later returning to '/'.
 useEffect(()=>{if(location.pathname!==initialIconPath||location.search||location.hash)setInitialIconPath(undefined);},[location.pathname,location.search,location.hash,initialIconPath]);
 if(!launch)return <LaunchCabinetFeatures.Provider value={handoff&&handoff.path===location.pathname&&location.state?.timeaxResume===handoff.token?handoff:undefined}>{children}</LaunchCabinetFeatures.Provider>;
 if(!unavailable)return <HostedLoading phase={reconnecting?(verified?"reconnectDestination":"reconnectSession"):(verified?"destination":"session")}/>;
 return <main className="auth-page">
  <div className="auth-main"><section className="auth-card" aria-label="Timeax">
   <img className="brand-mark-image" src={brandLogo} alt="Timeax" />
   <><p role="status">{t("auth.sessionUnavailable")}</p><div className="auth-form">
        <button className="button button--primary" type="button" onClick={()=>{setUnavailable(false);setAttempt(value=>value+1);}}>{t("auth.tryAgain")}</button>
        <button className="button button--outline" type="button" onClick={()=>{setUnavailable(false);setInitialIconPath(undefined);navigate("/",{replace:true});}}>{t("common.backHome")}</button>
       </div></>

  </section></div>
 </main>;
}
