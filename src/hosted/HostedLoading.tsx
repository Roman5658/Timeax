import {createContext,useContext,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {useTranslation} from "react-i18next";
import {BootRibbons} from "./BootRibbons";
import {workspaceRevealDelay} from "./workspace-reveal";
import {bootWakeCopy,formatBootElapsed,wakeHintAfterSeconds} from "./boot-copy";
import {hostedInitialLanguage} from "./hosted-i18n";
import "./hosted-loading.css";

const copy={
 pl:"Otwieramy panel…",
 en:"Opening your workspace…",
 ru:"Открываем кабинет…",
 uk:"Відкриваємо кабінет…",
} as const;
// Milestones are tied to the existing loader owners, not elapsed time or new reads.
const phases=['terms','role','access','workspaceModule','reconnectDestination','destination','reconnectSession','session','module'] as const;
export type BootPhase=typeof phases[number];
const progress:Record<BootPhase,number>={module:25,session:25,reconnectSession:25,destination:50,reconnectDestination:50,workspaceModule:50,access:50,role:75,terms:75};
const phaseCopy={
 pl:{module:"Wczytujemy aplikację…",session:"Sprawdzamy sesję…",reconnectSession:"Ponownie łączymy…",reconnectDestination:"Ponownie łączymy…",destination:"Szukamy Twojego panelu…",workspaceModule:"Wczytujemy panel…",access:"Sprawdzamy dostęp do panelu…",role:"Sprawdzamy uprawnienia…",terms:"Sprawdzamy regulamin…",progress:"Etap otwierania",ready:"Panel gotowy"},
 en:{module:"Loading the app…",session:"Checking your session…",reconnectSession:"Reconnecting…",reconnectDestination:"Reconnecting…",destination:"Finding your workspace…",workspaceModule:"Loading your workspace…",access:"Checking workspace access…",role:"Checking permissions…",terms:"Checking terms acceptance…",progress:"Opening progress",ready:"Workspace ready"},
 ru:{module:"Загружаем приложение…",session:"Проверяем аккаунт…",reconnectSession:"Восстанавливаем соединение…",reconnectDestination:"Восстанавливаем соединение…",destination:"Ищем ваш кабинет…",workspaceModule:"Загружаем интерфейс кабинета…",access:"Проверяем доступ к кабинету…",role:"Проверяем права доступа…",terms:"Проверяем принятие условий…",progress:"Этап загрузки",ready:"Кабинет готов"},
 uk:{module:"Завантажуємо застосунок…",session:"Перевіряємо обліковий запис…",reconnectSession:"Відновлюємо з’єднання…",reconnectDestination:"Відновлюємо з’єднання…",destination:"Шукаємо ваш кабінет…",workspaceModule:"Завантажуємо інтерфейс кабінету…",access:"Перевіряємо доступ до кабінету…",role:"Перевіряємо права доступу…",terms:"Перевіряємо прийняття умов…",progress:"Етап завантаження",ready:"Кабінет готовий"},
} as const;
type Register=(delta:1|-1)=>void;
type RegisterPhase=(phase:BootPhase,delta:1|-1)=>void;
const BootRequests=createContext<{register:RegisterPhase;ready:Register;primary:Register}|undefined>(undefined);

export function HostedLoadingProvider({children}:{children:ReactNode}){
 const {i18n}=useTranslation(undefined,{useSuspense:false});
 const lang=(i18n.resolvedLanguage??i18n.language??hostedInitialLanguage).split("-")[0];
 const [requests,setRequests]=useState<Partial<Record<BootPhase,number>>>({}),[workspaces,setWorkspaces]=useState(0);
 const [hold,setHold]=useState(false),[primary,setPrimary]=useState(0);
 const [callbacks]=useState(()=>({
  register:(phase:BootPhase,delta:1|-1)=>setRequests(count=>({...count,[phase]:(count[phase]??0)+delta})),
  ready:(delta:1|-1)=>setWorkspaces(count=>count+delta),
  primary:(delta:1|-1)=>setPrimary(count=>count+delta),
 }));
 const started=useRef<number|null>(null), workspaceAt=useRef<number|null>(null);
 const phase=phases.find(item=>(requests[item]??0)>0);
 const waiting=phase!==undefined;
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
 return <BootRequests.Provider value={callbacks}><div className="boot-app" inert={active||undefined}>{children}</div><HostedLoadingScene active={active} lang={lang} phase={phase??"module"} opening={workspaces>0&&!waiting}/></BootRequests.Provider>;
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
 const {i18n}=useTranslation(undefined,{useSuspense:false});
 const lang=(i18n.resolvedLanguage??i18n.language??hostedInitialLanguage).split("-")[0];
 return copy[lang as keyof typeof copy]??copy.pl;
}

export function HostedLoading({compact=false,phase="module"}:{compact?:boolean;phase?:BootPhase}){
 const register=useContext(BootRequests)?.register;
 const words=useLoadingWords();
 const {i18n}=useTranslation(undefined,{useSuspense:false});
 useLayoutEffect(()=>{
  if(compact||!register)return;
  register(phase,1);
  return()=>register(phase,-1);
 },[compact,register,phase]);
 if(compact)return <p role="status">{words}</p>;
 return register?null:<HostedLoadingScene active phase={phase} lang={(i18n.resolvedLanguage??i18n.language??hostedInitialLanguage).split("-")[0]}/>;
}

export function HostedLoadingScene({active,lang,phase="module",opening=false}:{active:boolean;lang:string;phase?:BootPhase;opening?:boolean}){
 const stages=phaseCopy[lang as keyof typeof phaseCopy]??phaseCopy.pl;
 const [lastMilestone,setLastMilestone]=useState(0);
 const milestone=progress[phase];
 useLayoutEffect(()=>{setLastMilestone(previous=>active?Math.max(previous,milestone):0)},[active,milestone]);
 const percent=opening?100:Math.max(lastMilestone,milestone);
 // Elapsed time is the honest primary signal while a sleeping host wakes;
 // the phase percentage stays secondary. The wake explanation appears only
 // once the wait is clearly longer than an ordinary load.
 const [elapsed,setElapsed]=useState(0);
 useEffect(()=>{
  if(!active){setElapsed(0);return;}
  const started=performance.now();
  setElapsed(0);
  const timer=window.setInterval(()=>setElapsed(Math.floor((performance.now()-started)/1000)),250);
  return()=>window.clearInterval(timer);
 },[active]);
 const waking=active&&!opening&&elapsed>=wakeHintAfterSeconds;
 return <div className="boot-scene" data-active={active?"true":"false"} aria-hidden={!active} aria-label="Timeax" aria-busy={active}>
  {active&&<div className="boot-atmosphere" aria-hidden="true"><BootRibbons/></div>}
  <div className="boot-content">
   <div className="boot-wordmark" aria-hidden="true">TIME<span>AX</span></div>
   <div className="boot-status" role="status">{opening?stages.ready:stages[phase]}{waking&&<small>{bootWakeCopy(lang)}</small>}</div>
   <div className="boot-progress"><progress aria-label={stages.progress} max={100} value={percent}/><strong aria-hidden="true">{formatBootElapsed(elapsed,lang)}</strong><span className="boot-percent" aria-hidden="true">{percent}%</span></div>
   <div className="boot-pulse" aria-hidden="true"><i/><i/><i/></div>
  </div>
 </div>;
}
