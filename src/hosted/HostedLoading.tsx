import {createContext,useContext,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {useTranslation} from "react-i18next";
import {BootRibbons} from "./BootRibbons";
import {workspaceRevealDelay} from "./workspace-reveal";
import "./hosted-loading.css";

const copy={
 pl:["Otwieramy panel…","Panel otworzy się automatycznie, gdy serwer będzie gotowy."],
 en:["Opening your workspace…","Your workspace will open automatically when the server is ready."],
 ru:["Открываем кабинет…","Кабинет откроется автоматически, когда сервер будет готов."],
 uk:["Відкриваємо кабінет…","Кабінет відкриється автоматично, коли сервер буде готовий."],
} as const;
const serverStatus={pl:"Serwer się uruchamia…",en:"Starting the server…",ru:"Сервер загружается…",uk:"Сервер завантажується…"} as const;
type Register=(delta:1|-1)=>void;
const BootRequests=createContext<{register:Register;ready:Register;primary:Register}|undefined>(undefined);

export function HostedLoadingProvider({children}:{children:ReactNode}){
 const {i18n}=useTranslation();
 const lang=(i18n.resolvedLanguage??i18n.language??"pl").split("-")[0];
 const [requests,setRequests]=useState(0),[workspaces,setWorkspaces]=useState(0);
 const [hold,setHold]=useState(false),[primary,setPrimary]=useState(0);
 const [callbacks]=useState(()=>({
  register:(delta:1|-1)=>setRequests(count=>count+delta),
  ready:(delta:1|-1)=>setWorkspaces(count=>count+delta),
  primary:(delta:1|-1)=>setPrimary(count=>count+delta),
 }));
 const started=useRef<number|null>(null), workspaceAt=useRef<number|null>(null);
 const waiting=requests>0;
 useLayoutEffect(()=>{
  if(waiting){
   workspaceAt.current=null;
   if(started.current===null)started.current=performance.now();
   setHold(true);
   return;
  }
  if(started.current===null)return;
  const end=()=>{
   started.current=null; workspaceAt.current=null;
   setHold(false);
  };
  // Login, consent and access errors are not subject to the animation.
  if(!workspaces){end();return;}
  const now=performance.now();
  workspaceAt.current??=now;
  const delay=workspaceRevealDelay({now,started:started.current,workspaceAt:workspaceAt.current,
   primaryPending:primary>0,reducedMotion:window.matchMedia("(prefers-reduced-motion: reduce)").matches});
  if(!delay){end();return;}
  const timer=window.setTimeout(end,delay);
  return()=>window.clearTimeout(timer);
 },[waiting,workspaces,primary]);
 const active=waiting||hold;
 return <BootRequests.Provider value={callbacks}><div className="boot-app" inert={active||undefined}>{children}</div><HostedLoadingScene active={active} lang={lang} opening={workspaces>0}/></BootRequests.Provider>;
}

export function WorkspaceBootReady(){
 const ready=useContext(BootRequests)?.ready;
 useLayoutEffect(()=>{
  if(!ready)return;
  ready(1);
  return()=>ready(-1);
 },[ready]);
 return null;
}

/** Extend an existing boot only. Later refreshes never bring the splash back. */
export function useWorkspaceBootPending(pending:boolean){
 const register=useContext(BootRequests)?.primary;
 useLayoutEffect(()=>{
  if(!register||!pending)return;
  register(1);
  return()=>register(-1);
 },[register,pending]);
}

export function WorkspaceSectionLoading(){
 useWorkspaceBootPending(true);
 return <HostedLoading compact/>;
}

function useLoadingWords(){
 const {i18n}=useTranslation();
 const lang=(i18n.resolvedLanguage??i18n.language??"pl").split("-")[0];
 return copy[lang as keyof typeof copy]??copy.pl;
}

export function HostedLoading({compact=false}:{compact?:boolean}){
 const register=useContext(BootRequests)?.register;
 const words=useLoadingWords();
 const {i18n}=useTranslation();
 useLayoutEffect(()=>{
  if(compact||!register)return;
  register(1);
  return()=>register(-1);
 },[compact,register]);
 if(compact)return <p role="status">{words[0]}</p>;
 return register?null:<HostedLoadingScene active lang={(i18n.resolvedLanguage??i18n.language??"pl").split("-")[0]}/>;
}

export function HostedLoadingScene({active,lang,opening=false}:{active:boolean;lang:string;opening?:boolean}){
 const words=copy[lang as keyof typeof copy]??copy.pl;
 const status=serverStatus[lang as keyof typeof serverStatus]??serverStatus.pl;
 return <div className="boot-scene" data-active={active?"true":"false"} aria-hidden={!active} aria-label="Timeax" aria-busy={active}>
  {active&&<div className="boot-atmosphere" aria-hidden="true"><BootRibbons/></div>}
  <div className="boot-content">
   <div className="boot-wordmark" aria-hidden="true">TIME<span>AX</span></div>
   <div className="boot-status" role="status">{opening?words[0]:status}<small>{opening?null:words[1]}</small></div>
   <div className="boot-pulse" aria-hidden="true"><i/><i/><i/></div>
  </div>
 </div>;
}
