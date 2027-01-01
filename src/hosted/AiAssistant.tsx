import {useEffect,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {Compass,Mic,Send,Sparkles,X} from 'lucide-react';
import {diagnosticSnapshot,installDiagnostics} from './assistant-diagnostics';
import {assistantAnchorPath} from './assistant-anchor';
import {buildTourSteps,isHelpRequest,TOUR_COPY,type TourMenuItem,type TourStep} from './assistant-tour';
import '../styles/ai-assistant.css';

type Action={type:'navigate'|'report'|'reload'|'confirm'|'tour';section?:string;organizationId?:string;month?:string;day?:string;label:string;confirmText?:string;payload?:Record<string,unknown>};
// The panel renders plain text; never show raw model markdown marks.
const visible=(text:string)=>text
 .replace(/\b(?:site|recipient|date)=[0-9a-f-]{36}\b/g,'')
 .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g,'')
 .replace(/\s{2,}/g,' ').trim();
const plain=(text:string)=>visible(text).replace(/\[([^\]]+)\]\([^)]*\)/g,'$1')
 .replace(/\*\*([^*]+)\*\*/g,'$1').replace(/__([^_]+)__/g,'$1')
 .replace(/\*([^*\n]+)\*/g,'$1').replace(/`([^`]+)`/g,'$1').replace(/\*\*/g,'');
type Message={role:'user'|'assistant';text:string;actions?:Action[];quickReplies?:string[];notice?:string};

const COPY={
 pl:{title:'Asystent Timeax',placeholder:'Zapytaj swoimi słowami…',send:'Wyślij',voice:'Mów',listening:'Słucham…',close:'Zamknij',
  greeting:'Cześć! Zapytaj o godziny, wynagrodzenie, paski wypłat albo dlaczego gabinet się nie otwiera. Możesz mówić głosem. Napisz help, a pokażę panel krok po kroku.',
  failed:'Nie udało się połączyć z asystentem. Spróbuj ponownie za chwilę.',reported:'Zgłoszenie wysłane do programisty. Dziękuję!',
  reportFailed:'Nie udało się wysłać zgłoszenia.',thinking:'Myślę…'},
 ru:{title:'Помощник Timeax',placeholder:'Спросите своими словами…',send:'Отправить',voice:'Голосом',listening:'Слушаю…',close:'Закрыть',
  greeting:'Здравствуйте! Спросите про часы, зарплату, расчётные листки или почему не открылся кабинет. Можно голосом. Напишите help — покажу кабинет по шагам.',
  failed:'Не удалось связаться с помощником. Попробуйте ещё раз через минуту.',reported:'Отчёт отправлен разработчику. Спасибо!',
  reportFailed:'Не удалось отправить отчёт.',thinking:'Думаю…'},
 uk:{title:'Помічник Timeax',placeholder:'Запитайте своїми словами…',send:'Надіслати',voice:'Голосом',listening:'Слухаю…',close:'Закрити',
  greeting:'Вітаю! Запитайте про години, зарплату, розрахункові листки або чому не відкрився кабінет. Можна голосом. Напишіть help — покажу кабінет по кроках.',
  failed:'Не вдалося зв’язатися з помічником. Спробуйте ще раз за хвилину.',reported:'Звіт надіслано розробнику. Дякую!',
  reportFailed:'Не вдалося надіслати звіт.',thinking:'Думаю…'},
} as const;
type Lang=keyof typeof COPY;

type SpeechRecognitionLike={
 lang:string;interimResults:boolean;maxAlternatives:number;
 start():void;stop():void;
 onresult:((event:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void)|null;
 onend:(()=>void)|null;onerror:(()=>void)|null;
};

export function AiAssistant({organizationId,section,role='worker',kind='agency',menu=[]}:{organizationId:string;section:string;role?:string;kind?:string;menu?:TourMenuItem[]}){
 const {i18n}=useTranslation();
 const lang:Lang=(['pl','ru','uk'] as const).includes(i18n.resolvedLanguage as Lang)?i18n.resolvedLanguage as Lang:'pl';
 const copy=COPY[lang];
 const navigate=useNavigate();
 const [open,setOpen]=useState(false);
 const [busy,setBusy]=useState(false);
 const [listening,setListening]=useState(false);
 const [draft,setDraft]=useState('');
 const [messages,setMessages]=useState<Message[]>([]);
 const recognitionRef=useRef<SpeechRecognitionLike|null>(null);
 const listRef=useRef<HTMLDivElement|null>(null);
 const inputRef=useRef<HTMLTextAreaElement|null>(null);
 // Opaque pending scenario state (e.g. a message draft) round-trips to the
 // server; it is never rendered in the chat.
 const pendingRef=useRef<unknown>(null);
 const [tour,setTour]=useState<{steps:TourStep[];index:number}|null>(null);
 const [tourRect,setTourRect]=useState<{top:number;left:number;width:number;height:number}|null>(null);
 const tourCopy=TOUR_COPY[lang];
 function startTour(){
  const steps=buildTourSteps(role,kind,menu,lang);
  if(!steps.length)return;
  setOpen(false);setTour({steps,index:0});
 }
 // Highlight the real element for the current step. On phones the menu is
 // collapsed off-screen, so open it first instead of highlighting empty space.
 useEffect(()=>{
  if(!tour)return;
  const step=tour.steps[tour.index];
  // The assistant itself opens the section for this step (navigation only,
  // never data-changing actions), then moves on after a reading pause.
  if(step.path&&window.location.pathname!==step.path)navigate(step.path);
  const pause=Math.min(6500,Math.max(4200,2600+step.text.length*16));
  const timer=window.setTimeout(()=>{
   setTour(current=>!current||current.index!==tour.index?current
    :tour.index>=tour.steps.length-1?null:{...tour,index:tour.index+1});
  },pause);
  return()=>window.clearTimeout(timer);
 },[tour,navigate]);
 useEffect(()=>{
  if(!tour)return;
  let cancelled=false;let tries=0;
  const measure=()=>{
   if(cancelled)return;
   const step=tour.steps[tour.index];
   const el=document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
   const rect=el?.getBoundingClientRect();
   const visible=rect&&rect.width>0&&rect.height>0&&rect.right>8&&rect.left<window.innerWidth-8&&rect.bottom>8&&rect.top<window.innerHeight-8;
   if(!visible&&tries<8){
    tries++;
    const menuButton=document.querySelector<HTMLElement>('.portal-mobile-menu');
    if(menuButton&&getComputedStyle(menuButton).display!=='none'&&step.target!=='assistant'&&step.target!=='absence')menuButton.click();
    window.setTimeout(measure,160);return;
   }
   if(visible&&rect){
    el?.scrollIntoView({block:'nearest',behavior:'smooth'});
    window.setTimeout(()=>{if(!cancelled){const r=el?.getBoundingClientRect();
     if(r)setTourRect({top:r.top,left:r.left,width:r.width,height:r.height})}},180);
   }else setTourRect(null);
  };
  measure();
  const onResize=()=>measure();
  window.addEventListener('resize',onResize);
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setTour(null)};
  window.addEventListener('keydown',onKey);
  return()=>{cancelled=true;window.removeEventListener('resize',onResize);window.removeEventListener('keydown',onKey)};
 },[tour]);
 useEffect(()=>{installDiagnostics()},[]);
 useEffect(()=>{listRef.current?.scrollTo({top:listRef.current.scrollHeight})},[messages,busy,open]);
 // Grow the composer like a messenger: reset first so shrinking works too,
 // then fit the full text up to the CSS cap and scroll inside beyond it.
 useEffect(()=>{
  const el=inputRef.current;if(!el)return;
  el.style.height='auto';
  const border=el.offsetHeight-el.clientHeight;
  el.style.height=Math.min(el.scrollHeight+border,132)+'px';
  el.style.overflowY=el.scrollHeight+border>132?'auto':'hidden';
 },[draft,open]);

 const speechCtor=typeof window!=='undefined'
  ?(window as unknown as {SpeechRecognition?:new()=>SpeechRecognitionLike;webkitSpeechRecognition?:new()=>SpeechRecognitionLike}).SpeechRecognition
   ??(window as unknown as {webkitSpeechRecognition?:new()=>SpeechRecognitionLike}).webkitSpeechRecognition
  :undefined;

 function listen(){
  if(!speechCtor||listening)return;
  const recognition=new speechCtor();
  recognition.lang=lang==='pl'?'pl-PL':lang==='ru'?'ru-RU':'uk-UA';
  recognition.interimResults=false;recognition.maxAlternatives=1;
  recognition.onresult=event=>{
   const text=event.results[0]?.[0]?.transcript?.trim();
   if(text)void send(text);
  };
  recognition.onend=()=>setListening(false);
  recognition.onerror=()=>setListening(false);
  recognitionRef.current=recognition;
  setListening(true);
  try{recognition.start()}catch{setListening(false)}
 }

 async function send(text:string,options?:{display?:string;payload?:Record<string,unknown>}){
  const message=text.trim();
  if(!message||busy)return;
  if(isHelpRequest(message)&&!options?.payload){
   setDraft('');
   setMessages(prev=>[...prev,{role:'user',text:message},
    {role:'assistant',text:tourCopy.intro,actions:[{type:'tour',label:tourCopy.start}]}]);
   return;
  }
  setDraft('');if(inputRef.current)inputRef.current.style.height='auto';
  const history=messages.slice(-8).map(m=>({role:m.role,text:m.text}));
  // The bubble shows the human label, never a technical payload.
  setMessages(prev=>[...prev,{role:'user',text:visible(options?.display??message)}]);
  setBusy(true);
  try{
   const response=await fetch('/api/timeax/assistant',{method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({message,language:lang,organizationId,section,history,diagnostics:diagnosticSnapshot(),
     ...(options?.payload?{action:options.payload}:{}),state:pendingRef.current})});
   if(!response.ok)throw Error('assistant');
   const data=await response.json() as {text:string;actions?:Action[];quickReplies?:string[];notice?:string;state?:unknown};
   pendingRef.current=data.state??null;
   setMessages(prev=>[...prev,{role:'assistant',text:data.text,actions:data.actions,quickReplies:data.quickReplies,notice:data.notice}]);
  }catch{
   setMessages(prev=>[...prev,{role:'assistant',text:copy.failed}]);
  }finally{setBusy(false)}
 }

 async function report(){
  try{
   const lastUser=[...messages].reverse().find(m=>m.role==='user')?.text??'';
   const response=await fetch('/api/timeax/assistant/report',{method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({note:lastUser,organizationId,section,diagnostics:diagnosticSnapshot()})});
   if(!response.ok)throw Error('report');
   setMessages(prev=>[...prev,{role:'assistant',text:copy.reported}]);
  }catch{
   setMessages(prev=>[...prev,{role:'assistant',text:copy.reportFailed}]);
  }
 }

 function runAction(action:Action){
  if(action.type==='tour'){startTour();return}
  if(action.type==='confirm'&&(action.confirmText||action.payload)){
   void send(action.confirmText??action.label,{display:action.label,payload:action.payload});return}
  if(action.type==='report'){void report();return}
  if(action.type==='reload'){window.location.reload();return}
  if(action.type==='navigate'){
   const path=assistantAnchorPath(action,organizationId);
   if(!path)return;
   navigate(path);
   setOpen(false);
   // Same-page anchors (already in «Мой кабинет» for that month) change
   // nothing visually by themselves; scroll to the section top so the
   // tap always has a visible result.
   requestAnimationFrame(()=>window.scrollTo({top:0,behavior:'smooth'}));
   window.setTimeout(()=>window.scrollTo({top:0,behavior:'smooth'}),350);
  }
 }

 const tourOverlay=tour?(()=>{
  const step=tour.steps[tour.index];const last=tour.index>=tour.steps.length-1;
  const cardStyle=tourRect&&window.innerWidth>640
   ?{top:Math.min(Math.max(tourRect.top,12),window.innerHeight-260),
     left:Math.min(tourRect.left+tourRect.width+16,window.innerWidth-372)}
   :undefined;
  return <div className="ai-tour" role="dialog" aria-modal="true" aria-label={step.title}>
   {tourRect
    ?<div className="ai-tour-highlight" style={{top:tourRect.top-6,left:tourRect.left-6,
      width:tourRect.width+12,height:tourRect.height+12}}/>
    :<div className="ai-tour-dim" onClick={()=>setTour(null)}/>}
   <div className="ai-tour-card" style={cardStyle}>
    <small>{tourCopy.step(tour.index+1,tour.steps.length)}</small>
    <strong>{step.title}</strong>
    <p>{step.text}</p>
    <div className="ai-tour-progress"><span key={tour.index} style={{animationDuration:Math.min(6500,Math.max(4200,2600+step.text.length*16))+'ms'}}/></div>
    <div className="ai-tour-actions">
     {!last&&<button type="button" onClick={()=>setTour({...tour,index:tour.index+1})}>{tourCopy.skipStep}</button>}
     <button type="button" className="is-primary" autoFocus onClick={()=>setTour(null)}>{tourCopy.close}</button>
    </div>
   </div>
  </div>;
 })():null;
 if(!open)return <><div className="ai-assistant-dock">
  {!tour&&<button type="button" className="ai-tour-button" aria-label={tourCopy.start} title={tourCopy.start} onClick={startTour}>
   <Compass size={17}/><span>{tourCopy.tour}</span></button>}
  <button type="button" data-tour="assistant" className="ai-assistant-fab" aria-label={copy.title} title={copy.title} onClick={()=>setOpen(true)}>
   <Sparkles size={24}/></button></div>{tourOverlay}</>;
 return <section className="ai-assistant-panel" aria-label={copy.title}>
  <header><strong><Sparkles size={17}/> {copy.title}</strong>
   <span className="ai-assistant-header-actions">
    <button type="button" aria-label={tourCopy.start} title={tourCopy.start} onClick={startTour}><Compass size={18}/></button>
    <button type="button" aria-label={copy.close} onClick={()=>setOpen(false)}><X size={18}/></button>
   </span></header>
  <div className="ai-assistant-messages" ref={listRef}>
   {messages.length===0&&<p className="ai-assistant-msg is-assistant">{copy.greeting}</p>}
   {messages.map((m,index)=><div key={index} className={'ai-assistant-msg is-'+m.role}>
    <p>{plain(m.text)}</p>
    {m.notice&&<small>{m.notice}</small>}
    {m.actions&&m.actions.length>0&&<div className="ai-assistant-actions">
     {m.actions.map((action,i)=><button key={i} type="button" onClick={()=>runAction(action)}>{action.label}</button>)}
    </div>}
    {m.quickReplies&&m.quickReplies.length>0&&<div className="ai-assistant-actions">
     {m.quickReplies.map((reply,i)=><button key={i} type="button" onClick={()=>void send(reply)}>{reply}</button>)}
    </div>}
   </div>)}
   {busy&&<p className="ai-assistant-msg is-assistant">{copy.thinking}</p>}
  </div>
  <form className="ai-assistant-form" onSubmit={event=>{event.preventDefault();void send(draft)}}>
   {speechCtor&&<button type="button" className="ai-assistant-voice" aria-label={copy.voice} title={copy.voice}
    aria-pressed={listening} onClick={listen}>
    <Mic size={18}/><span>{listening?copy.listening:copy.voice}</span></button>}
   <textarea ref={inputRef} value={draft} rows={1} onChange={event=>setDraft(event.target.value)}
    onKeyDown={event=>{
     if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing){
      event.preventDefault();void send(draft);
     }
    }}
    placeholder={copy.placeholder} maxLength={2000}/>
   <button type="submit" className="ai-assistant-send" aria-label={copy.send} title={copy.send}
    disabled={busy||!draft.trim()}><Send size={18}/></button>
  </form>
 </section>;
}
