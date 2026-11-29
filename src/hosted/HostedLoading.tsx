import {createContext,useContext,useLayoutEffect,useRef,useState,type CSSProperties,type ReactNode} from "react";
import {useTranslation} from "react-i18next";
import "./hosted-loading.css";

const copy={
 pl:["Otwieramy panel…","Panel otworzy się automatycznie, gdy serwer będzie gotowy.","Kalendarz","Ewidencja godzin","Rozliczenie","Otwórz ewidencję","Przygotuj rozliczenie","Wyślij","Wysłano"],
 en:["Opening your workspace…","Your workspace will open automatically when the server is ready.","Calendar","Timesheet","Payslip","Open timesheet","Prepare payslip","Send","Sent"],
 ru:["Открываем кабинет…","Кабинет откроется автоматически, когда сервер будет готов.","Календарь","Табель","Расчётный листок","Открыть табель","Сформировать расчётку","Отправить","Отправлено"],
 uk:["Відкриваємо кабінет…","Кабінет відкриється автоматично, коли сервер буде готовий.","Календар","Табель","Розрахунковий листок","Відкрити табель","Сформувати розрахунок","Надіслати","Надіслано"],
} as const;
const serverStatus={pl:"Serwer się uruchamia…",en:"Starting the server…",ru:"Сервер загружается…",uk:"Сервер завантажується…"} as const;
const cloudPoint=(x:number,y:number,index:number,spread:number)=>({
 left:x+"%",top:y+"%","--dx":Math.round(Math.cos(index*2.399)*spread)+"px","--dy":Math.round(Math.sin(index*2.399)*spread*.72)+"px",
}) as CSSProperties;
const outlineDots=Array.from({length:44},(_,i)=>{
 const j=i%22;
 const primary=i<22;
 return cloudPoint(primary?3+(j%11)*9.4:j<11?1:99,primary?j<11?3:97:5+(j%11)*9,i,58+(i*23)%72);
});
const glyphs=[
 ["11111","00100","00100","00100","00100","00100","00100"],
 ["111","010","010","010","010","010","111"],
 ["10001","11011","10101","10101","10001","10001","10001"],
 ["11111","10000","10000","11110","10000","10000","11111"],
 ["01110","10001","10001","11111","10001","10001","10001"],
 ["10001","10001","01010","00100","01010","10001","10001"],
];
const letterDots=glyphs.flatMap((rows,letter)=>rows.flatMap((row,y)=>Array.from(row,(bit,x)=>bit==="1"
 ?cloudPoint(2+16.4*letter+(x+(letter===1?1:0))*2.8+(6-y)*.38,13+y*12,letter*43+y*7+x,60+(letter*43+y*7+x)*17%85):null).filter(dot=>dot!==null)));
const particles=Array.from({length:24},(_,i)=>({left:`${(i*47+13)%100}%`,top:`${(i*29+8)%100}%`,animationDelay:`-${(i*19)%30/10}s`}));

const cycleMs=3000;
const BootRequests=createContext<{register:(delta:1|-1)=>void;ready:(delta:1|-1)=>void}|undefined>(undefined);

export function HostedLoadingProvider({children}:{children:ReactNode}){
 const [requests,setRequests]=useState(0),[workspaces,setWorkspaces]=useState(0);
 const [hold,setHold]=useState(false);
 const [callbacks]=useState(()=>({
  register:(delta:1|-1)=>setRequests(count=>count+delta),
  ready:(delta:1|-1)=>setWorkspaces(count=>count+delta),
 }));
 const started=useRef<number|null>(null);
 const waiting=requests>0;
 useLayoutEffect(()=>{
  if(waiting){
   if(started.current===null)started.current=performance.now();
   setHold(true);
   return;
  }
  if(started.current===null)return;
  const end=()=>{
   started.current=null;
   setHold(false);
  };
  // Errors and sign-in prompts remain visible immediately; no artificial wait for reduced motion.
  if(!workspaces||window.matchMedia("(prefers-reduced-motion: reduce)").matches){end();return;}
  const elapsed=performance.now()-started.current;
  const boundary=Math.max(1,Math.ceil(elapsed/cycleMs))*cycleMs;
  const timer=window.setTimeout(end,Math.max(0,boundary-elapsed));
  return()=>window.clearTimeout(timer);
 },[waiting,workspaces]);
 const active=waiting||hold;
 return <BootRequests.Provider value={callbacks}><div className="boot-app" inert={active||undefined}>{children}</div><HostedLoadingScene active={active}/></BootRequests.Provider>;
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

function useLoadingWords(){
 const {i18n}=useTranslation();
 const lang=(i18n.resolvedLanguage??i18n.language??"pl").split("-")[0];
 return copy[lang as keyof typeof copy]??copy.pl;
}

export function HostedLoading({compact=false}:{compact?:boolean}){
 const register=useContext(BootRequests)?.register;
 const words=useLoadingWords();
 useLayoutEffect(()=>{
  if(compact||!register)return;
  register(1);
  return()=>register(-1);
 },[compact,register]);
 if(compact)return <p role="status">{words[0]}</p>;
 return register?null:<HostedLoadingScene active/>;
}

function HostedLoadingScene({active}:{active:boolean}){
 const words=useLoadingWords();
 const {i18n}=useTranslation();
 const lang=(i18n.resolvedLanguage??i18n.language??"pl").split("-")[0];
 const status=serverStatus[lang as keyof typeof serverStatus]??serverStatus.pl;
 return <div className="boot-scene" data-active={active?"true":"false"} aria-hidden={!active} aria-label="Timeax" aria-busy={active}>
  <div className="boot-atmosphere" aria-hidden="true">
   <svg viewBox="0 0 720 1280" preserveAspectRatio="xMidYMid slice">
    <defs>
     <linearGradient id="boot-blue" x2="1" y2=".7"><stop stopColor="#1946ae" stopOpacity=".06"/><stop offset=".55" stopColor="#3b92ff" stopOpacity=".68"/><stop offset=".74" stopColor="#a6ddff"/><stop offset="1" stopColor="#347dff" stopOpacity=".12"/></linearGradient>
     <linearGradient id="boot-mint" x2="1" y2=".7"><stop stopColor="#00b291" stopOpacity=".12"/><stop offset=".38" stopColor="#20dcb0" stopOpacity=".65"/><stop offset=".68" stopColor="#a4fff1"/><stop offset="1" stopColor="#08b99a" stopOpacity=".06"/></linearGradient>
    </defs>
    <g className="boot-ribbon boot-ribbon--blue"><path d="M-140 343 Q78 420 240 215 T860 5 Q520 99 320 237 T-140 343Z"/><path d="M-90 1178 Q182 1220 377 1016 T840 956 Q605 925 427 1054 T-90 1178Z"/></g>
    <g className="boot-ribbon boot-ribbon--mint"><path d="M-145 441 Q117 442 308 219 T862 105 Q602 71 387 248 T-145 441Z"/><path d="M-130 1290 Q141 1336 416 1111 T854 1033 Q627 1021 466 1159 T-130 1290Z"/></g>
   </svg>
   <div className="boot-sparks">{particles.map((style,i)=><i key={i} style={style}/>)}</div>
  </div>
  <div className="boot-content">
   <div className="boot-pages" aria-hidden="true">
    {["calendar","timesheet","pay"].map(kind=><div key={kind} className={"boot-panel-sparks boot-beat--"+kind}>
     {outlineDots.map((style,i)=><i key={i} style={style}/>)}
    </div>)}
     <div className="boot-page boot-page--calendar"><header>{words[2]}</header><div className="boot-grid">{Array.from({length:28},(_,i)=><span key={i} data-shift={[7,8,9,10,14,15,16,17,18,21,22].includes(i)||undefined}>{i+1}</span>)}</div><div className="boot-action">{words[5]} ›<i/></div></div>
     <div className="boot-page boot-page--timesheet"><header>{words[3]}</header><div className="boot-rows">{[17,18,19].map((d,i)=><div key={d}><span>{d}</span><span>{i===2?"14:00–22:00":"06:00–14:00"}</span><span>8 h</span></div>)}</div><div className="boot-action">{words[6]} ›<i/></div></div>
     <div className="boot-page boot-page--pay"><header>{words[4]}</header><div className="boot-amount"><span>3 200 zł − 320 zł</span><strong>2 880 zł</strong></div><div className="boot-action"><span>{words[7]} ›</span><span className="boot-sent">✓ {words[8]}</span><i/></div></div>
   </div>
   <div className="boot-wordmark" aria-hidden="true"><b>TIME<span>AX</span></b>
    {letterDots.map((style,i)=><i key={i} style={style}/>)}
   </div>
   <div className="boot-status" role="status">{status}<small>{words[1]}</small></div>
  </div>
 </div>;
}
