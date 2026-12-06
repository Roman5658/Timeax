import {loadHostedCabinetModule} from "./load-hosted-cabinet";
import {HostedLoading} from "./HostedLoading";
import {useEffect,useState,type ReactNode} from "react";
import {useLocation,useNavigate} from "react-router-dom";
import {useTranslation} from "react-i18next";
import brandLogo from "../components/timeax-brand.webp";
import {checkInstalledLaunch,installedLaunch,readWorkspaceHint,writeWorkspaceHint,type WorkspaceHint} from "./pwa-launch";
import {LaunchCabinetFeatures} from "./launch-cabinet-features";
import type {CabinetFeatures} from "../modules/auth/registration/contract/registration-client";

import type {WorkspaceAccess} from "./workspace-access";

const launchTimeoutMs=8_000;
function isStandalone(){
 // Safari's install mode is also exposed by navigator.standalone on iOS.
 return window.matchMedia("(display-mode: standalone)").matches||(navigator as Navigator&{standalone?:boolean}).standalone===true;
}

/** Only initial Home Screen launches (including older shortcuts) resume here.
 * Password reauthentication, invitation and workspace deep links stay on their own routes. */
export function InstalledAppResume({children}:{children:ReactNode}){
 const location=useLocation(),navigate=useNavigate(),{t}=useTranslation();
 const [initialIconPath,setInitialIconPath]=useState(()=>installedLaunch(location,window.location.origin,isStandalone())==="home-icon"?location.pathname:undefined);
 const launch=installedLaunch(location,window.location.origin,initialIconPath===location.pathname);
 const [handoff,setHandoff]=useState<{token:string;path:string;features:CabinetFeatures;access?:WorkspaceAccess}>();
 useEffect(()=>{
  if(!launch&&handoff&&location.state?.timeaxResume!==handoff.token)setHandoff(undefined);
 },[handoff,launch,location.state]);
 const [attempt,setAttempt]=useState(0),[unavailable,setUnavailable]=useState(false);
 useEffect(()=>{
  if(!launch){setUnavailable(false);return;}
  // Download code while resolving the session; do not read or expose workspace data here.
  void loadHostedCabinetModule().catch(()=>{});
  const controller=new AbortController();
  const timer=window.setTimeout(()=>{setUnavailable(true);controller.abort();},launchTimeoutMs);
  let features:CabinetFeatures|undefined,access:WorkspaceAccess|undefined,hint:WorkspaceHint|undefined;
  try{hint=readWorkspaceHint(window.sessionStorage)}catch{/* Optional hint. */}
  void checkInstalledLaunch(window.location.origin,window.fetch.bind(window),controller.signal,launch,(_,value,verified)=>{features=value;access=verified;},hint).then(result=>{
   if(controller.signal.aborted)return;
   window.clearTimeout(timer);
   if(result.state==="unavailable"){setUnavailable(true);return;}
   if(result.state!=="workspace")try{writeWorkspaceHint(window.sessionStorage)}catch{/* Optional hint. */}
   setInitialIconPath(undefined);
   if(result.state==="workspace"||result.state==="profile"){
    // The workspace still verifies current access before showing any private data.
    if(result.state==="workspace"&&features){
     const token=location.key+":"+attempt;
     setHandoff({token,path:result.path,features,access});
     navigate(result.path,{replace:true,state:{timeaxResume:token}});
    }else navigate(result.path,{replace:true});
   }else if(location.pathname!=="/")navigate("/",{replace:true});
  });
  return()=>{window.clearTimeout(timer);controller.abort();};
 },[attempt,launch,navigate,location.key,location.pathname]);
 // A route change during verification cancels this launch, even if later returning to '/'.
 useEffect(()=>{if(location.pathname!==initialIconPath||location.search||location.hash)setInitialIconPath(undefined);},[location.pathname,location.search,location.hash,initialIconPath]);
 if(!launch)return <LaunchCabinetFeatures.Provider value={handoff&&handoff.path===location.pathname&&location.state?.timeaxResume===handoff.token?handoff:undefined}>{children}</LaunchCabinetFeatures.Provider>;
 if(!unavailable)return <HostedLoading/>;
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
