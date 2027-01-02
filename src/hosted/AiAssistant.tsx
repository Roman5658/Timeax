import {useEffect,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {Compass,Eye,EyeOff,Mic,Pause,Play,Send,Sparkles,X} from 'lucide-react';
import {diagnosticSnapshot,installDiagnostics} from './assistant-diagnostics';
import {assistantAnchorPath} from './assistant-anchor';
import {applyTourPlan,buildTourSteps,isHelpRequest,isHideTourRequest,tourCardPlacement,TOUR_COPY,type TourMenuItem,type TourStep} from './assistant-tour';
import '../styles/ai-assistant.css';

type Action={type:'navigate'|'report'|'reload'|'confirm'|'tour'|'language';section?:string;organizationId?:string;month?:string;day?:string;language?:string;label:string;confirmText?:string;payload?:Record<string,unknown>};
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
 en:{title:'Timeax assistant',placeholder:'Ask in your own words…',send:'Send',voice:'Voice',listening:'Listening…',close:'Close',
  greeting:'Hello! Ask about hours, salary, payslips or why your workspace did not open. You can speak by voice. Type help and I will walk you through the workspace step by step.',
  failed:'Could not reach the assistant. Please try again in a minute.',reported:'Report sent to the developer. Thank you!',
  reportFailed:'Could not send the report.',thinking:'Thinking…'},
} as const;
type Lang=keyof typeof COPY;

type SpeechRecognitionLike={
 lang:string;interimResults:boolean;maxAlternatives:number;
 start():void;stop():void;
 onresult:((event:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void)|null;
 onend:(()=>void)|null;onerror:(()=>void)|null;
};

export function AiAssistant({organizationId,section,role='worker',kind='agency',menu=[],personalRate}:{organizationId:string;section:string;role?:string;kind?:string;menu?:TourMenuItem[];personalRate?:{basis:'gross'|'net';cents:number}}){
 const {i18n}=useTranslation();
 const lang:Lang=(['pl','ru','uk','en'] as const).includes(i18n.resolvedLanguage as Lang)?i18n.resolvedLanguage as Lang:'pl';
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
 const [tour,setTour]=useState<{steps:TourStep[];index:number;paused:boolean}|null>(null);
 const [tourAsk,setTourAsk]=useState('');
 // The Tour button can be hidden by people who already know the cabinet;
 // it comes back with the help/tour command in the assistant.
 const [tourHidden,setTourHidden]=useState(()=>{try{return window.localStorage.getItem('timeax-tour-hidden')==='1'}catch{return false}});
 function setTourButtonHidden(hidden:boolean){
  setTourHidden(hidden);
  try{if(hidden)window.localStorage.setItem('timeax-tour-hidden','1');
   else window.localStorage.removeItem('timeax-tour-hidden')}catch{/* private mode */}
 }
 const [tourRect,setTourRect]=useState<{top:number;left:number;width:number;height:number}|null>(null);
 const tourCopy=TOUR_COPY[lang];
 function startTour(){
  const steps=buildTourSteps(role,kind,menu,lang);
  if(!steps.length)return;
  setOpen(false);setTour({steps,index:0,paused:false});
  // The server reads the capability map, this role/cabinet and the visible
  // menu, and personalises the wording (Gemini when available). Any
  // failure keeps the built-in explanations — the tour never waits on it.
  void fetch('/api/timeax/assistant',{method:'POST',credentials:'same-origin',cache:'no-store',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({message:'tour',language:lang,organizationId,section,
    action:{kind:'tour',menu:menu.map(item=>({section:item.section,label:item.label}))}})})
   .then(response=>response.ok?response.json():null)
   .then(data=>{
    if(!data?.tour)return;
    setTour(current=>current&&current.index===0
     ?{...current,steps:applyTourPlan(current.steps,data.tour)}:current);
   }).catch(()=>{});
 }
 function askAboutTourStep(){
  if(!tour)return;
  const step=tour.steps[tour.index];
  const question=tourAsk.trim();
  if(!question)return;
  setTourAsk('');
  setTour({...tour,paused:true});
  setOpen(true);
  void send(question,{payload:{kind:'tour-question',section:step.id,
   menu:menu.map(item=>({section:item.section,label:item.label}))}});
 }
 // Highlight the real element for the current step. On phones the menu is
 // collapsed off-screen, so open it first instead of highlighting empty space.
 useEffect(()=>{
  if(!tour||tour.paused)return;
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
 // Highlight exactly what the card explains: the heading of the opened
 // section (data-tour-section), the absence button, or the assistant
 // button. The menu item is only a fallback. The mobile menu is closed
 // for section steps — it sits above the tour layer and would cover the
 // section (live defect: frame left over the week controls).
 useEffect(()=>{
  if(!tour)return;
  let cancelled=false;let tries=0;let scrolled=false;
  setTourRect(null);
  const step=tour.steps[tour.index];
  const closeMenu=()=>{
   if(document.querySelector('.portal-sidebar.is-open'))
    document.querySelector<HTMLElement>('.portal-mobile-close')?.click();
  };
  const target=():HTMLElement|null=>{
   if(step.target==='absence'||step.target==='assistant')
    return document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
   return document.querySelector<HTMLElement>(`[data-tour-section="${step.target}"]`)
    ??document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
  };
  const measure=()=>{
   if(cancelled)return;
   closeMenu();
   const el=target();
   const rect=el?.getBoundingClientRect();
   const centerX=rect?rect.left+rect.width/2:0,centerY=rect?rect.top+rect.height/2:0;
   const visible=Boolean(rect&&rect.width>0&&rect.height>0
    &&centerX>0&&centerX<window.innerWidth&&centerY>0&&centerY<window.innerHeight);
   if(!visible){
    if(tries<10){
     // Section content may still be loading after navigation.
     tries++;window.setTimeout(measure,180);return;
    }
    setTourRect(null);return;
   }
   if(el&&!scrolled){
    scrolled=true;
    // Scroll the highlighted element into the space the card will not
    // occupy: on phones the card is a compact bottom sheet, so the
    // element must end above it, never underneath it.
    const reserve=window.innerWidth<=640?Math.min(330,window.innerHeight*0.46):90;
    const visibleBottom=window.innerHeight-reserve;
    if(rect!.bottom>visibleBottom)
     window.scrollBy({top:rect!.bottom-visibleBottom+12,behavior:'smooth'});
    else if(rect!.top<76)
     window.scrollBy({top:rect!.top-76,behavior:'smooth'});
    else el.scrollIntoView({block:'nearest',behavior:'smooth'});
   }
   setTourRect(current=>{
    const next={top:rect!.top,left:rect!.left,width:rect!.width,height:rect!.height};
    return current&&Math.abs(current.top-next.top)<1&&Math.abs(current.left-next.left)<1
     &&Math.abs(current.width-next.width)<1&&Math.abs(current.height-next.height)<1
     ?current:next;
   });
  };
  closeMenu();
  measure();
  // Re-measure while the step is shown: async section rendering, menu
  // animation and scrolling must never leave a stale frame behind.
  const interval=window.setInterval(measure,350);
  const onResize=()=>measure();
  window.addEventListener('resize',onResize);
  window.addEventListener('scroll',onResize,true);
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setTour(null)};
  window.addEventListener('keydown',onKey);
  return()=>{cancelled=true;window.clearInterval(interval);
   window.removeEventListener('resize',onResize);
   window.removeEventListener('scroll',onResize,true);
   window.removeEventListener('keydown',onKey)};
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
  recognition.lang=lang==='pl'?'pl-PL':lang==='ru'?'ru-RU':lang==='en'?'en-US':'uk-UA';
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
  if(isHideTourRequest(message)&&!options?.payload){
   setDraft('');setTourButtonHidden(true);
   setMessages(prev=>[...prev,{role:'user',text:message},
    {role:'assistant',text:tourCopy.tourHidden}]);
   return;
  }
  if(isHelpRequest(message)&&!options?.payload){
   setDraft('');setTourButtonHidden(false);
   setMessages(prev=>[...prev,{role:'user',text:message},
    {role:'assistant',text:tourCopy.intro,actions:[{type:'tour',label:tourCopy.start}]}]);
   return;
  }
  setDraft('');if(inputRef.current)inputRef.current.style.height='auto';
  // Payslips under key: walk the screen live while the server checks —
  // «Учёт времени» (hours, timesheets, rates) then «Расчётные листки»
  // (drafts, deductions). The card never covers the shown section and
  // the close button stops the walk; the answer reopens the panel.
  const payslipWalk=role==='agency_admin'&&!options?.payload
   &&/(листки|листк|зарплату\s+всем|paski|wynagrodzenia\s+wszystkim|розрахунков|payslips|payroll)/i.test(message)
   &&/(сделай|подготовь|отправ|рассветн|расч|przygotuj|zrób|wyślij|зроби|підготуй|надішл|prepare|make|send)/i.test(message);
  if(payslipWalk){
   const walkCopy={
    ru:['Проверяю часы, табели и ставки работников.','Считаю черновики и проверяю вычеты.'],
    pl:['Sprawdzam godziny, karty i stawki pracowników.','Liczę szkice i sprawdzam potrącenia.'],
    uk:['Перевіряю години, табелі й ставки працівників.','Рахую чернетки й перевіряю вирахування.'],
    en:['Checking workers’ hours, timesheets and rates.','Calculating drafts and checking deductions.']}[lang];
   const steps=(['timecards','payslips'] as const).map((sec,i)=>{
    const item=menu.find(m=>m.section===sec);
    return {id:sec,title:item?.label??sec,text:walkCopy[i],target:sec,path:item?.path};
   }).filter(step=>step.path);
   if(steps.length){setOpen(false);setTour({steps,index:0,paused:false});}
  }
  const history=messages.slice(-8).map(m=>({role:m.role,text:m.text}));
  // The bubble shows the human label, never a technical payload.
  setMessages(prev=>[...prev,{role:'user',text:visible(options?.display??message)}]);
  setBusy(true);
  try{
   const response=await fetch('/api/timeax/assistant',{method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({message,language:lang,organizationId,section,history,diagnostics:diagnosticSnapshot(),
     ...(personalRate?{personalRate:{basis:personalRate.basis,cents:personalRate.cents}}:{}),
     ...(options?.payload?{action:options.payload}:{}),state:pendingRef.current})});
   if(!response.ok)throw Error('assistant');
   const data=await response.json() as {text:string;actions?:Action[];quickReplies?:string[];notice?:string;state?:unknown};
   pendingRef.current=data.state??null;
   // A single language action means the user named the language:
   // switch at once, same as the header switcher. Several language
   // actions are choice buttons and wait for the tap.
   const languageActions=(data.actions??[]).filter(a=>a.type==='language'&&a.language);
   if(languageActions.length===1
    &&(['pl','uk','ru','en'] as const).includes(languageActions[0].language as Lang))
    void i18n.changeLanguage(languageActions[0].language);
   setMessages(prev=>[...prev,{role:'assistant',text:data.text,actions:data.actions,quickReplies:data.quickReplies,notice:data.notice}]);
  }catch{
   setMessages(prev=>[...prev,{role:'assistant',text:copy.failed}]);
  }finally{setBusy(false);
   if(payslipWalk){setTour(null);setOpen(true);}}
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
  // Same mechanism as the language switcher in the cabinet header.
  if(action.type==='language'&&action.language
   &&(['pl','uk','ru','en'] as const).includes(action.language as Lang)){
   void i18n.changeLanguage(action.language);return}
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
  // The card never covers the highlighted element: placement picks
  // the opposite side of the element, clamped into the viewport.
  const placement=tourCardPlacement(tourRect,
   {width:window.innerWidth,height:window.innerHeight},
   window.innerWidth<=640?{width:window.innerWidth-16,height:330}:{width:356,height:340});
  const cardStyle={top:placement.top,left:placement.left};
  return <div className="ai-tour" role="dialog" aria-modal="true" aria-label={step.title}>
   {tourRect
    ?<div className="ai-tour-highlight" style={{top:tourRect.top-6,left:tourRect.left-6,
      width:tourRect.width+12,height:tourRect.height+12}}/>
    :<div className="ai-tour-dim" onClick={()=>setTour(null)}/>}
   <div className="ai-tour-card" style={cardStyle}>
    <small>{tourCopy.step(tour.index+1,tour.steps.length)}</small>
    <strong>{step.title}</strong>
    <p>{step.text}</p>
    <div className={'ai-tour-progress'+(tour.paused?' is-paused':'')}><span key={tour.index+'-'+String(tour.paused)} style={{animationDuration:Math.min(6500,Math.max(4200,2600+step.text.length*16))+'ms'}}/></div>
    <form className="ai-tour-ask" onSubmit={event=>{event.preventDefault();askAboutTourStep()}}>
     <textarea value={tourAsk} rows={1} onChange={event=>setTourAsk(event.target.value)}
      onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing){
       event.preventDefault();askAboutTourStep();}}}
      placeholder={tourCopy.askPlaceholder} aria-label={tourCopy.ask} maxLength={500}/>
     <button type="submit" disabled={!tourAsk.trim()}>{tourCopy.ask}</button>
    </form>
    <div className="ai-tour-actions">
     <button type="button" disabled={tour.index===0}
      onClick={()=>setTour({...tour,index:Math.max(0,tour.index-1)})}>{tourCopy.back}</button>
     <button type="button" aria-pressed={tour.paused}
      onClick={()=>setTour({...tour,paused:!tour.paused})}>
      {tour.paused?<Play size={14}/>:<Pause size={14}/>} {tour.paused?tourCopy.resume:tourCopy.pause}</button>
     {!last&&<button type="button" onClick={()=>setTour({...tour,index:tour.index+1})}>{tourCopy.skipStep}</button>}
     <button type="button" className="is-primary" autoFocus onClick={()=>setTour(null)}>{tourCopy.close}</button>
    </div>
   </div>
  </div>;
 })():null;
 if(!open)return <><div className="ai-assistant-dock">
  {!tour&&!tourHidden&&<button type="button" className="ai-tour-button" aria-label={tourCopy.start} title={tourCopy.start} onClick={startTour}>
   <Compass size={17}/><span>{tourCopy.tour}</span></button>}
  <button type="button" data-tour="assistant" className="ai-assistant-fab" aria-label={copy.title} title={copy.title} onClick={()=>setOpen(true)}>
   <Sparkles size={24}/></button></div>{tourOverlay}</>;
 return <section className="ai-assistant-panel" aria-label={copy.title}>
  <header><strong><Sparkles size={17}/> {copy.title}</strong>
   <span className="ai-assistant-header-actions">
    <button type="button" aria-label={tourCopy.start} title={tourCopy.start} onClick={startTour}><Compass size={18}/></button>
    <button type="button" aria-label={tourHidden?tourCopy.showTour:tourCopy.hideTour}
     title={tourHidden?tourCopy.showTour:tourCopy.hideTour} aria-pressed={tourHidden}
     onClick={()=>setTourButtonHidden(!tourHidden)}>{tourHidden?<Eye size={18}/>:<EyeOff size={18}/>}</button>
    <button type="button" aria-label={copy.close} onClick={()=>setOpen(false)}><X size={18}/></button>
   </span></header>
  {tour&&<div className="ai-tour-resume">
   <span>{tourCopy.tourPaused}: {tour.steps[tour.index].title}</span>
   <button type="button" onClick={()=>{setOpen(false);setTour({...tour,paused:false})}}>{tourCopy.resumeTour}</button>
   <button type="button" onClick={()=>setTour(null)}>{tourCopy.close}</button>
  </div>}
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
