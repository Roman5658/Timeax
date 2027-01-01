import {loadHostedCabinetModule} from "./load-hosted-cabinet";
import {HostedLoading} from "./HostedLoading";
import {useEffect,useRef,useState,type ReactNode} from "react";
import {useLocation,useNavigate} from "react-router-dom";
import {useTranslation} from "react-i18next";
import brandLogo from "../components/timeax-brand.webp";
import {browserEntryLaunch,browserResumeAction,checkInstalledLaunch,installedLaunch,readWorkspaceHint,writeWorkspaceHint,readRememberedWorkspaceHint,writeRememberedWorkspaceHint,type WorkspaceHint} from "./pwa-launch";
import {resumeBannerCopy} from "./boot-copy";
import {hostedInitialLanguage} from "./hosted-i18n";
import {cacheEpoch} from "./worker-month-cache";
import {LaunchCabinetFeatures} from "./launch-cabinet-features";
import type {CabinetFeatures} from "../modules/auth/registration/contract/registration-client";

import type {WorkspaceAccess} from "./workspace-access";

import {browserStartupTiming,retryInstalledStartup} from "./retry-installed-startup";
function isStandalone(){
 // Safari's install mode is also exposed by navigator.standalone on iOS.
 return window.matchMedia("(display-mode: standalone)").matches||(navigator as Navigator&{standalone?:boolean}).standalone===true;
}

type ResumeOffer={path:string;features?:CabinetFeatures;access?:WorkspaceAccess};

/** Home Screen and plain browser entry points resume here.
 * Password reauthentication, invitation and workspace deep links stay on their own routes.
 * Installed launches (/app, Home Screen icon) keep the splash: the cabinet is
 * what the user asked for. Ordinary browser entry renders the landing page
 * immediately and checks the session behind it — a fast answer with no user
 * interaction still resumes directly, a slow one offers the cabinet with a
 * banner instead of blocking or yanking the first screen. */
export function InstalledAppResume({children}:{children:ReactNode}){
 const location=useLocation(),navigate=useNavigate(),{t,i18n}=useTranslation(undefined,{useSuspense:false});
 const [initialIconPath,setInitialIconPath]=useState(()=>installedLaunch(location,window.location.origin,isStandalone())==="home-icon"?location.pathname:undefined);
 const [browserChecked,setBrowserChecked]=useState(false);
 const browserEntry=browserEntryLaunch(location,window.location.origin);
 const launch=installedLaunch(location,window.location.origin,initialIconPath===location.pathname)??(!browserChecked?browserEntry:undefined);
 const browserLaunch=launch==="browser-entry";
 useEffect(()=>{if(!browserEntry&&!launch)setBrowserChecked(false);},[browserEntry,launch]);
 const [handoff,setHandoff]=useState<{token:string;path:string;features:CabinetFeatures;access?:WorkspaceAccess}>();
 useEffect(()=>{
  if(!launch&&handoff&&location.state?.timeaxResume!==handoff.token)setHandoff(undefined);
 },[handoff,launch,location.state]);
 const [offer,setOffer]=useState<ResumeOffer>();
 const pathnameRef=useRef(location.pathname);
 pathnameRef.current=location.pathname;
 const interactedRef=useRef(false);
 useEffect(()=>{
  if(!browserLaunch)return;
  interactedRef.current=false;
  const mark=()=>{interactedRef.current=true;};
  const options={passive:true} as const;
  window.addEventListener("pointerdown",mark,options);
  window.addEventListener("keydown",mark);
  window.addEventListener("wheel",mark,options);
  return()=>{
   window.removeEventListener("pointerdown",mark);
   window.removeEventListener("keydown",mark);
   window.removeEventListener("wheel",mark);
  };
 },[browserLaunch]);
 const [attempt,setAttempt]=useState(0),[unavailable,setUnavailable]=useState(false),[verified,setVerified]=useState(false),[reconnecting,setReconnecting]=useState(false);
 useEffect(()=>{
  if(!launch){setUnavailable(false);return;}
  setVerified(false);setReconnecting(false);
  // Download code while resolving the session; do not read or expose workspace data here.
  // On the public landing page wait until the session is verified, so an
  // anonymous visit does not compete with the cabinet bundle.
  if(launch!=="browser-entry")void loadHostedCabinetModule().catch(()=>{});
  const started=performance.now();
  const controller=new AbortController();
  let features:CabinetFeatures|undefined,access:WorkspaceAccess|undefined,hint:WorkspaceHint|undefined;
  try{hint=readWorkspaceHint(window.sessionStorage)}catch{/* Optional hint. */}
  if(!hint)try{hint=readRememberedWorkspaceHint(window.localStorage,cacheEpoch())}catch{/* Optional remembered route. */}
  let reads=0;
  const checking=retryInstalledStartup(signal=>{
   // Only the visual milestone is retained; every attempt still validates the session.
   if(reads++>0)setReconnecting(true);
   return checkInstalledLaunch(window.location.origin,window.fetch.bind(window),signal,launch,(_,value,verifiedAccess)=>{features=value;access=verifiedAccess;},hint,()=>{
    if(controller.signal.aborted||signal.aborted)return;
    setVerified(true);setReconnecting(false);
    void loadHostedCabinetModule().catch(()=>{});
   });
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
    const resume:ResumeOffer={path:result.path,features:result.state==="workspace"?features:undefined,access:result.state==="workspace"?access:undefined};
    if(launch==="browser-entry"){
     const action=browserResumeAction({elapsedMs:performance.now()-started,interacted:interactedRef.current,pathname:pathnameRef.current});
     if(action==="drop")return;
     if(action==="banner"){setOffer(resume);return;}
    }
    openResume(resume);
   }else if(launch!=="browser-entry"&&pathnameRef.current!=="/")navigate("/",{replace:true});
  });
  return()=>controller.abort();
  // Route changes inside the entry (landing <-> login) keep the same check;
  // leaving the entry changes `launch` and aborts it via the cleanup.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[attempt,launch,navigate]);
 // A route change during verification cancels this launch, even if later returning to '/'.
 useEffect(()=>{if(location.pathname!==initialIconPath||location.search||location.hash)setInitialIconPath(undefined);},[location.pathname,location.search,location.hash,initialIconPath]);
 function openResume(resume:ResumeOffer){
  setOffer(undefined);
  // The workspace still verifies current access before showing any private data.
  if(resume.features){
   const token=location.key+":"+attempt+":"+Date.now();
   setHandoff({token,path:resume.path,features:resume.features,access:resume.access});
   navigate(resume.path,{replace:true,state:{timeaxResume:token}});
  }else navigate(resume.path,{replace:true});
 }
 const page=<LaunchCabinetFeatures.Provider value={handoff&&handoff.path===location.pathname&&location.state?.timeaxResume===handoff.token?handoff:undefined}>{children}</LaunchCabinetFeatures.Provider>;
 if(!launch||browserLaunch){
  const copy=resumeBannerCopy(i18n.resolvedLanguage??i18n.language??hostedInitialLanguage);
  const showOffer=offer&&(location.pathname==="/"||location.pathname==="/login");
  return <>{page}{showOffer&&<div className="resume-banner" role="status">
   <span>{copy.signedIn}</span>
   <button type="button" className="resume-banner-open" onClick={()=>openResume(offer)}>{copy.open}</button>
   <button type="button" className="resume-banner-close" aria-label={copy.close} onClick={()=>setOffer(undefined)}>✕</button>
  </div>}</>;
 }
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
