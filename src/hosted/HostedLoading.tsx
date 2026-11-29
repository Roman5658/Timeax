import {useEffect,useState} from "react";
import {useTranslation} from "react-i18next";
import "./hosted-loading.css";

const copy={
 pl:["Otwieramy panel…","Uruchamianie serwera może chwilę potrwać.","Kalendarz","Ewidencja godzin","Rozliczenie","Otwórz ewidencję","Przygotuj rozliczenie","Wyślij","Wysłano"],
 en:["Opening your workspace…","The server may take a moment to start.","Calendar","Timesheet","Payslip","Open timesheet","Prepare payslip","Send","Sent"],
 ru:["Открываем кабинет…","Серверу может понадобиться время на запуск.","Календарь","Табель","Расчётный листок","Открыть табель","Сформировать расчётку","Отправить","Отправлено"],
 uk:["Відкриваємо кабінет…","Серверу може знадобитися час для запуску.","Календар","Табель","Розрахунковий листок","Відкрити табель","Сформувати розрахунок","Надіслати","Надіслано"],
} as const;
const particles=Array.from({length:24},(_,i)=>({left:`${(i*47+13)%100}%`,top:`${(i*29+8)%100}%`,animationDelay:`-${(i*19)%75/10}s`}));

export function HostedLoading({compact=false}:{compact?:boolean}){
 const {i18n}=useTranslation();
 const lang=(i18n.resolvedLanguage??i18n.language??"pl").split("-")[0];
 const words=copy[lang as keyof typeof copy]??copy.pl;
 const [showArt,setShowArt]=useState(false),[slow,setSlow]=useState(false);
 useEffect(()=>{
  if(compact)return;
  const reveal=window.setTimeout(()=>setShowArt(true),160);
  const explain=window.setTimeout(()=>setSlow(true),4500);
  return()=>{window.clearTimeout(reveal);window.clearTimeout(explain);};
 },[compact]);
 if(compact)return <p role="status">{words[0]}</p>;
 return <main className="boot-scene" aria-label="Timeax" aria-busy="true">
  {showArt&&<div className="boot-atmosphere" aria-hidden="true">
   <svg viewBox="0 0 720 1280" preserveAspectRatio="xMidYMid slice">
    <defs>
     <linearGradient id="boot-blue" x2="1" y2=".7"><stop stopColor="#1946ae" stopOpacity=".06"/><stop offset=".55" stopColor="#3b92ff" stopOpacity=".68"/><stop offset=".74" stopColor="#a6ddff"/><stop offset="1" stopColor="#347dff" stopOpacity=".12"/></linearGradient>
     <linearGradient id="boot-mint" x2="1" y2=".7"><stop stopColor="#00b291" stopOpacity=".12"/><stop offset=".38" stopColor="#20dcb0" stopOpacity=".65"/><stop offset=".68" stopColor="#a4fff1"/><stop offset="1" stopColor="#08b99a" stopOpacity=".06"/></linearGradient>
    </defs>
    <g className="boot-ribbon boot-ribbon--blue"><path d="M-140 343 Q78 420 240 215 T860 5 Q520 99 320 237 T-140 343Z"/><path d="M-90 1178 Q182 1220 377 1016 T840 956 Q605 925 427 1054 T-90 1178Z"/></g>
    <g className="boot-ribbon boot-ribbon--mint"><path d="M-145 441 Q117 442 308 219 T862 105 Q602 71 387 248 T-145 441Z"/><path d="M-130 1290 Q141 1336 416 1111 T854 1033 Q627 1021 466 1159 T-130 1290Z"/></g>
   </svg>
   <div className="boot-sparks">{particles.map((style,i)=><i key={i} style={style}/>)}</div>
  </div>}
  <div className="boot-content">
   <div className="boot-pages" aria-hidden="true">
    {showArt&&<>
     <div className="boot-page boot-page--calendar"><header>{words[2]}</header><div className="boot-grid">{Array.from({length:28},(_,i)=><span key={i} data-shift={[7,8,9,10,14,15,16,17,18,21,22].includes(i)||undefined}>{i+1}</span>)}</div><div className="boot-action">{words[5]} ›<i/></div></div>
     <div className="boot-page boot-page--timesheet"><header>{words[3]}</header><div className="boot-rows">{[17,18,19].map((d,i)=><div key={d}><span>{d}</span><span>{i===2?"14:00–22:00":"06:00–14:00"}</span><span>8 h</span></div>)}</div><div className="boot-action">{words[6]} ›<i/></div></div>
     <div className="boot-page boot-page--pay"><header>{words[4]}</header><div className="boot-amount"><span>3 200 zł − 320 zł</span><strong>2 880 zł</strong></div><div className="boot-action"><span>{words[7]} ›</span><span className="boot-sent">✓ {words[8]}</span><i/></div></div>
    </>}
   </div>
   <div className="boot-wordmark" aria-hidden="true">TIME<span>AX</span></div>
   <div className="boot-status" role="status">{words[0]}{slow&&<small>{words[1]}</small>}</div>
  </div>
 </main>;
}

export function WorkspaceArrival(){
 const [visible,setVisible]=useState(true);
 useEffect(()=>{
  const clear=window.setTimeout(()=>setVisible(false),360);
  return()=>window.clearTimeout(clear);
 },[]);
 if(!visible)return null;
 return <div className="boot-arrival" aria-hidden="true"><div className="boot-arrival__logo">
  {Array.from({length:12},(_,index)=><i key={index}/>)}
  <b>TIME<span>AX</span></b>
 </div></div>;
}
