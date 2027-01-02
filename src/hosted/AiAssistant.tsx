import {useEffect,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {ChevronDown,ChevronUp,Compass,Eye,EyeOff,Mic,MousePointer2,Pause,Play,Send,Sparkles,X} from 'lucide-react';
import {diagnosticSnapshot,dispatchSoftRefresh,installDiagnostics,setDiagnosticSection} from './assistant-diagnostics';
import {assistantAnchorPath} from './assistant-anchor';
import {applyTourPlan,assessSectionLoad,buildTourSteps,cursorTargetPoint,isHelpRequest,isHideTourRequest,nextCursorPhase,planCursorMove,tourAutoAdvanceMs,tourCardPlacement,TOUR_COPY,type CursorRunPhase,type SectionLoadProbe,type SectionLoadState,type TourMenuItem,type TourRect,type TourStep} from './assistant-tour';
import '../styles/ai-assistant.css';

type Action={type:'navigate'|'report'|'reload'|'refresh'|'confirm'|'tour'|'language';section?:string;organizationId?:string;month?:string;day?:string;language?:string;label:string;confirmText?:string;payload?:Record<string,unknown>};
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
 pl:{title:'Asystent Timeax',placeholder:'Zapytaj swoimi słowami…',send:'Wyślij',voice:'Mów',listening:'Słucham…',close:'Zamknij',collapse:'Zwiń',expand:'Rozwiń',
  greeting:'Cześć! Zapytaj o godziny, wynagrodzenie, paski wypłat albo dlaczego gabinet się nie otwiera. Możesz mówić głosem. Napisz help, a pokażę panel krok po kroku.',
  failed:'Nie udało się połączyć z asystentem. Spróbuj ponownie za chwilę.',reported:'Zgłoszenie wysłane do programisty. Dziękuję!',
  reportFailed:'Nie udało się wysłać zgłoszenia.',thinking:'Myślę…'},
 ru:{title:'Помощник Timeax',placeholder:'Спросите своими словами…',send:'Отправить',voice:'Голосом',listening:'Слушаю…',close:'Закрыть',collapse:'Свернуть',expand:'Развернуть',
  greeting:'Здравствуйте! Спросите про часы, зарплату, расчётные листки или почему не открылся кабинет. Можно голосом. Напишите help — покажу кабинет по шагам.',
  failed:'Не удалось связаться с помощником. Попробуйте ещё раз через минуту.',reported:'Отчёт отправлен разработчику. Спасибо!',
  reportFailed:'Не удалось отправить отчёт.',thinking:'Думаю…'},
 uk:{title:'Помічник Timeax',placeholder:'Запитайте своїми словами…',send:'Надіслати',voice:'Голосом',listening:'Слухаю…',close:'Закрити',collapse:'Згорнути',expand:'Розгорнути',
  greeting:'Вітаю! Запитайте про години, зарплату, розрахункові листки або чому не відкрився кабінет. Можна голосом. Напишіть help — покажу кабінет по кроках.',
  failed:'Не вдалося зв’язатися з помічником. Спробуйте ще раз за хвилину.',reported:'Звіт надіслано розробнику. Дякую!',
  reportFailed:'Не вдалося надіслати звіт.',thinking:'Думаю…'},
 en:{title:'Timeax assistant',placeholder:'Ask in your own words…',send:'Send',voice:'Voice',listening:'Listening…',close:'Close',collapse:'Collapse',expand:'Expand',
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

// --- Section load probing & tour targets --------------------------------
// data-tour attributes may be absent, so fall back to the real cabinet
// structure: the page heading inside .portal-content, the menu link for
// the step path, and a primary-looking button in the section. Nothing
// here clicks or changes the page; it only reads geometry and text.
const LOADING_TEXT=/загруз|завантаж|открываем|відкриваємо|проверяем|перевіряємо|подождите|зачекайте|loading|checking|please wait|ładowan|wczyt|otwieramy|sprawdzamy|czekaj/i;
const EMPTY_TEXT=/нет данных|пока пусто|ничего нет|немає даних|поки порожньо|no data|nothing here|brak danych|nic tu nie ma/i;
const KEY_BUTTON_SKIP=/обновить|refresh|odśwież|оновити|закрыть|close|zamknij|закрити|назад|back|wstecz|меню|menu|помощь|help|pomoc|допомога/i;
function elementVisible(el:HTMLElement|null):el is HTMLElement{
 if(!el)return false;
 const rect=el.getBoundingClientRect();
 if(rect.width<=0||rect.height<=0)return false;
 const style=window.getComputedStyle(el);
 if(style.display==='none'||style.visibility==='hidden')return false;
 const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
 return cx>-40&&cx<window.innerWidth+40&&cy>-40&&cy<window.innerHeight+40;
}
function rectOf(el:HTMLElement|null):TourRect|null{
 if(!elementVisible(el))return null;
 const r=el.getBoundingClientRect();
 return {top:r.top,left:r.left,width:r.width,height:r.height};
}
function tourHeading(step:TourStep):HTMLElement|null{
 const marked=document.querySelector<HTMLElement>(`[data-tour-section="${step.target}"]`);
 if(marked)return marked;
 if(step.path&&window.location.pathname!==step.path)return null;
 return document.querySelector<HTMLElement>('.portal-content .page-heading')
  ??document.querySelector<HTMLElement>('.page-heading')
  ??document.querySelector<HTMLElement>('.portal-content h1')
  ??document.querySelector<HTMLElement>('main h1');
}
function tourMenuLink(step:TourStep):HTMLElement|null{
 const marked=document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
 if(elementVisible(marked))return marked;
 if(step.path){
  const link=[...document.querySelectorAll<HTMLElement>('a.portal-nav-link')]
   .find(el=>{try{return new URL((el as HTMLAnchorElement).href).pathname===step.path}catch{return false}});
  if(elementVisible(link??null))return link??null;
 }
 return null;
}
function tourKeyButton(step:TourStep):HTMLElement|null{
 const marked=document.querySelector<HTMLElement>(
  `[data-tour-action="${step.target}"],[data-tour="${step.target}-action"]`);
 if(elementVisible(marked))return marked;
 const main=document.querySelector<HTMLElement>('.portal-content')??document.querySelector<HTMLElement>('main');
 if(!main)return null;
 const candidates=[...main.querySelectorAll<HTMLElement>('button,a.button')]
  .filter(el=>elementVisible(el)&&!(el as HTMLButtonElement).disabled
   &&!el.closest('.ai-tour,.ai-assistant-panel,.page-heading')
   &&(el.textContent??'').trim().length>=2&&(el.textContent??'').trim().length<=60
   &&!KEY_BUTTON_SKIP.test((el.textContent??'').trim())
   &&!KEY_BUTTON_SKIP.test(el.getAttribute('aria-label')??''));
 const verb=/добавить|создать|отправить|сообщить|записать|пригласить|выдать|подготовить|dodaj|utwórz|wyślij|zgłoś|zapisz|zaproś|wydaj|przygotuj|додати|створити|надіслати|повідомити|записати|запросити|видати|підготувати|\b(add|create|send|report|record|invite|issue|prepare)\b/i;
 return candidates.find(el=>/primary/.test(el.className))
  ??candidates.find(el=>verb.test((el.textContent??'').trim()))??null;
}
function probeTourStep(step:TourStep):{probe:SectionLoadProbe;heading:HTMLElement|null;key:HTMLElement|null}{
 // The assistant / absence buttons are either on screen or not; the
 // section behind them loading does not block explaining the button.
 if(step.target==='assistant'||step.target==='absence'){
  const button=document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
  const visible=elementVisible(button);
  return {probe:{hasHeading:visible,hasContent:visible,hasLoadingIndicator:false},
   heading:visible?button:null,key:null};
 }
 const main=document.querySelector<HTMLElement>('.portal-content')??document.querySelector<HTMLElement>('main');
 const heading=tourHeading(step);
 const onPath=!step.path||window.location.pathname===step.path;
 if(!main||!onPath)
  return {probe:{hasHeading:false,hasContent:false,hasLoadingIndicator:true},heading:null,key:null};
 const boot=document.querySelector('.boot-scene[data-active="true"]');
 const indicator=boot??main.querySelector(
  '[aria-busy="true"],.route-loading,[class*="skeleton" i],[class*="spinner" i]');
 const statusLoading=[...main.querySelectorAll('[role="status"]')]
  .some(el=>LOADING_TEXT.test(el.textContent??''));
 const text=(main.innerText??'').trim();
 const headingText=(heading?.innerText??'').trim();
 const bodyText=text.replace(headingText,'').trim();
 const contentEls=main.querySelectorAll(
  'table,li,input,select,textarea,[class*="card"],[class*="panel"],[class*="notice-box"]');
 const hasContent=contentEls.length>0||bodyText.length>60;
 return {probe:{
   hasHeading:Boolean(heading&&(headingText.length>0||elementVisible(heading))),
   hasContent,
   hasLoadingIndicator:Boolean(indicator)||statusLoading,
   hasEmptyState:EMPTY_TEXT.test(text)&&contentEls.length===0,
  },heading,key:null};
}

export function AiAssistant({organizationId,section,role='worker',kind='agency',menu=[],personalRate}:{organizationId:string;section:string;role?:string;kind?:string;menu?:TourMenuItem[];personalRate?:{basis:'gross'|'net';cents:number}}){
 const {i18n}=useTranslation();
 const lang:Lang=(['pl','ru','uk','en'] as const).includes(i18n.resolvedLanguage as Lang)?i18n.resolvedLanguage as Lang:'pl';
 const copy=COPY[lang];
 const navigate=useNavigate();
 const [open,setOpen]=useState(false);
 const [collapsed,setCollapsed]=useState(false);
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
 // The hint card can collapse to a small plaque so the highlighted
 // section and the guide cursor stay the main thing on screen; the
 // question field is folded away until asked for.
 const [tourCardCollapsed,setTourCardCollapsed]=useState(false);
 const [tourAskOpen,setTourAskOpen]=useState(false);
 // The Tour button can be hidden by people who already know the cabinet;
 // it comes back with the help/tour command in the assistant.
 const [tourHidden,setTourHidden]=useState(()=>{try{return window.localStorage.getItem('timeax-tour-hidden')==='1'}catch{return false}});
 function setTourButtonHidden(hidden:boolean){
  setTourHidden(hidden);
  try{if(hidden)window.localStorage.setItem('timeax-tour-hidden','1');
   else window.localStorage.removeItem('timeax-tour-hidden')}catch{/* private mode */}
 }
 const [tourRect,setTourRect]=useState<TourRect|null>(null);
 const [tourKeyRect,setTourKeyRect]=useState<TourRect|null>(null);
 const [tourCursorRect,setTourCursorRect]=useState<TourRect|null>(null);
 // Load state of the current tour step: the card explains a section only
 // after it really loaded; until then it says so, with seconds.
 const [tourLoad,setTourLoad]=useState<{index:number;state:SectionLoadState;seconds:number;epoch:number}>(
  {index:-1,state:'loading',seconds:0,epoch:0});
 const tourStepStartRef=useRef<{key:string;at:number;readyAt:number|null}>({key:'',at:0,readyAt:null});
 // Visible assistant cursor for actions. Visual only (pointer-events:
 // none); the existing handler runs after the press ring, never a DOM
 // click by the cursor itself. Stop/Esc before the press cancels it.
 type CursorVisual={x:number;y:number;durationMs:number;phase:'move'|'press';label:string};
 const [cursor,setCursor]=useState<CursorVisual|null>(null);
 const [cursorStatus,setCursorStatus]=useState('');
 const [cursorWaiting,setCursorWaiting]=useState(false);
 const cursorTimersRef=useRef<number[]>([]);
 const cursorPhaseRef=useRef<CursorRunPhase>('done');
 const cursorResolveRef=useRef<((ran:boolean)=>void)|null>(null);
 const cursorPosRef=useRef<{x:number;y:number}|null>(null);
 const cursorFollowRef=useRef(0);
 function stopCursor(){
  cursorFollowRef.current++;
  setCursorWaiting(false);
  const next=nextCursorPhase(cursorPhaseRef.current,'stop');
  if(next==='stopped'){
   cursorPhaseRef.current=next;
   cursorTimersRef.current.forEach(timer=>window.clearTimeout(timer));
   cursorTimersRef.current=[];
   setCursor(null);
   setCursorStatus(tourCopy.cursorStopped);
   cursorResolveRef.current?.(false);
   cursorResolveRef.current=null;
  }
 }
 function runWithCursor(label:string,target:TourRect|null,handler:()=>void):Promise<boolean>{
  stopCursor();
  if(!target){handler();return Promise.resolve(true)}
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const to=cursorTargetPoint(target);
  const from=cursorPosRef.current??{x:window.innerWidth-72,y:window.innerHeight-72};
  const plan=planCursorMove(from,to,{reducedMotion:reduced});
  cursorPhaseRef.current='move';
  setCursorStatus(tourCopy.cursorMoving(label));
  setCursor({x:plan.from.x,y:plan.from.y,durationMs:0,phase:'move',label});
  return new Promise<boolean>(resolve=>{
   cursorResolveRef.current=resolve;
   const timers:number[]=[];
   cursorTimersRef.current=timers;
   // Let the start position paint, then transition to the target.
   timers.push(window.setTimeout(()=>{
    setCursor({x:plan.to.x,y:plan.to.y,durationMs:plan.durationMs,phase:'move',label});
   },40));
   timers.push(window.setTimeout(()=>{
    cursorPhaseRef.current=nextCursorPhase(cursorPhaseRef.current,'arrived');
    cursorPosRef.current=plan.to;
    setCursorStatus(tourCopy.cursorPress(label));
    setCursor({x:plan.to.x,y:plan.to.y,durationMs:0,phase:'press',label});
   },40+plan.durationMs));
   timers.push(window.setTimeout(()=>{
    cursorPhaseRef.current=nextCursorPhase(cursorPhaseRef.current,'pressed');
    handler();
    cursorResolveRef.current=null;
    resolve(true);
    timers.push(window.setTimeout(()=>setCursor(null),240));
   },40+plan.durationMs+plan.pressMs));
  });
 }
 // After a navigate action, glide to the opened section heading once it
 // is on screen. Stoppable like the action cursor; navigation itself
 // has already happened by then and is not undone by Stop.
 function followCursorToHeading(label:string,path:string){
  const token=++cursorFollowRef.current;
  setCursorWaiting(true);
  let tries=0;
  const check=()=>{
   if(cursorFollowRef.current!==token)return;
   const heading=window.location.pathname===path
    ?document.querySelector<HTMLElement>('.portal-content .page-heading,main h1'):null;
   const rect=rectOf(heading);
   if(rect){setCursorWaiting(false);void runWithCursor(label,rect,()=>{});return}
   if(++tries>24){setCursorWaiting(false);return}
   window.setTimeout(check,300);
  };
  window.setTimeout(check,350);
 }
 useEffect(()=>{
  if(!cursor&&!cursorWaiting)return;
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')stopCursor()};
  window.addEventListener('keydown',onKey);
  return()=>window.removeEventListener('keydown',onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[cursor,cursorWaiting]);
 const tourCopy=TOUR_COPY[lang];
 function startTour(){
  const steps=buildTourSteps(role,kind,menu,lang);
  if(!steps.length)return;
  setOpen(false);setCollapsed(false);tourStepStartRef.current={key:'',at:0,readyAt:null};
  setTourLoad({index:0,state:'loading',seconds:0,epoch:0});setTour({steps,index:0,paused:false});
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
 // The assistant itself opens the section for this step (navigation
 // only, never data-changing actions). Auto-advance happens only after
 // the section really loaded (tourLoad) plus the reading pause; while
 // it loads, or after a load timeout, the tour waits for the person.
 useEffect(()=>{
  if(!tour||tour.paused)return;
  const step=tour.steps[tour.index];
  if(step.path&&window.location.pathname!==step.path)navigate(step.path);
  const pause=tourLoad.index===tour.index
   ?tourAutoAdvanceMs(tourLoad.state,tour.paused,step.text.length):null;
  // Deps use load state/index only: the seconds counter ticking must
  // not restart the reading-pause timer every second.
  if(pause===null)return;
  const timer=window.setTimeout(()=>{
   setTour(current=>!current||current.index!==tour.index?current
    :tour.index>=tour.steps.length-1?null:{...tour,index:tour.index+1});
  },pause);
  return()=>window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[tour,tourLoad.state,tourLoad.index,navigate]);
 // Probe the opened section: heading + real content and no loading
 // indicator/skeleton means ready. Highlight the heading and, where
 // one exists, the section's key button; the guide cursor glides to
 // the heading first, then to the key button. The mobile menu is
 // closed for section steps — it would cover the section.
 useEffect(()=>{
  if(!tour){setTourRect(null);setTourKeyRect(null);setTourCursorRect(null);return}
  let cancelled=false;let scrolled=false;
  const step=tour.steps[tour.index];
  const key=tour.index+':'+step.id+':'+tourLoad.epoch;
  if(tourStepStartRef.current.key!==key)
   tourStepStartRef.current={key,at:Date.now(),readyAt:null};
  const closeMenu=()=>{
   if(document.querySelector('.portal-sidebar.is-open'))
    document.querySelector<HTMLElement>('.portal-mobile-close')?.click();
  };
  const sameRect=(a:TourRect|null,b:TourRect|null)=>
   a===b||Boolean(a&&b&&Math.abs(a.top-b.top)<1&&Math.abs(a.left-b.left)<1
    &&Math.abs(a.width-b.width)<1&&Math.abs(a.height-b.height)<1);
  const measure=()=>{
   if(cancelled)return;
   closeMenu();
   const {probe,heading}=probeTourStep(step);
   const elapsed=Date.now()-tourStepStartRef.current.at;
   const assessed=assessSectionLoad(probe,elapsed);
   if(assessed.state==='ready'&&tourStepStartRef.current.readyAt===null)
    tourStepStartRef.current.readyAt=Date.now();
   const seconds=Math.floor(elapsed/1000);
   setTourLoad(current=>current.index===tour.index&&current.state===assessed.state
    &&current.seconds===seconds?current
    :{index:tour.index,state:assessed.state,seconds,epoch:current.epoch});
   const primary=rectOf(heading)??rectOf(tourMenuLink(step));
   const keyRect=assessed.state==='ready'&&step.target!=='assistant'&&step.target!=='absence'
    ?rectOf(tourKeyButton(step)):null;
   const usableKey=keyRect&&primary
    &&Math.abs(keyRect.top-primary.top)+Math.abs(keyRect.left-primary.left)>4?keyRect:null;
   setTourRect(current=>sameRect(current,primary)?current:primary);
   setTourKeyRect(current=>sameRect(current,usableKey)?current:usableKey);
   const readyFor=tourStepStartRef.current.readyAt
    ?Date.now()-tourStepStartRef.current.readyAt:0;
   const cursorRect=assessed.state==='ready'
    ?(usableKey&&readyFor>1500?usableKey:primary):null;
   setTourCursorRect(current=>sameRect(current,cursorRect)?current:cursorRect);
   if(primary&&assessed.state==='ready'&&!scrolled){
    scrolled=true;
    // Scroll the highlighted element into the space the card will not
    // occupy: on phones the card is a compact bottom sheet, so the
    // element must end above it, never underneath it.
    const reserve=window.innerWidth<=640?(tourCardCollapsed?150:Math.min(270,window.innerHeight*0.38)):90;
    const visibleBottom=window.innerHeight-reserve;
    if(primary.top+primary.height>visibleBottom)
     window.scrollBy({top:primary.top+primary.height-visibleBottom+12,behavior:'smooth'});
    else if(primary.top<76)
     window.scrollBy({top:primary.top-76,behavior:'smooth'});
   }
  };
  closeMenu();
  measure();
  // Re-probe while the step is shown: the section may still be loading,
  // and async rendering/scrolling must never leave a stale frame.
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
  // tourLoad.epoch restarts the wait on "wait longer"; other tourLoad
  // changes are outputs of this effect, not inputs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[tour,tourLoad.epoch,tourCardCollapsed]);
 useEffect(()=>{installDiagnostics()},[]);
 useEffect(()=>{setDiagnosticSection(section)},[section]);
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
   if(text)sendWithCursor(text,document.querySelector<HTMLElement>('.ai-assistant-send'));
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
   if(steps.length){setOpen(false);tourStepStartRef.current={key:'',at:0,readyAt:null};setTourLoad({index:0,state:'loading',seconds:0,epoch:0});setTour({steps,index:0,paused:false});}
  }
  const history=messages.slice(-8).map(m=>({role:m.role,text:m.text}));
  // The bubble shows the human label, never a technical payload.
  setMessages(prev=>[...prev,{role:'user',text:visible(options?.display??message)}]);
  setBusy(true);
  try{
   const response=await fetch('/api/timeax/assistant',{method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({message,language:lang,organizationId,section,history,diagnostics:diagnosticSnapshot({section}),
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
    body:JSON.stringify({note:lastUser,organizationId,section,diagnostics:diagnosticSnapshot({section})})});
   if(!response.ok)throw Error('report');
   setMessages(prev=>[...prev,{role:'assistant',text:copy.reported}]);
  }catch{
   setMessages(prev=>[...prev,{role:'assistant',text:copy.reportFailed}]);
  }
 }

 function runAction(action:Action,button?:HTMLElement|null){
  if(action.type==='tour'){startTour();return}
  // Same mechanism as the language switcher in the cabinet header.
  if(action.type==='language'&&action.language
   &&(['pl','uk','ru','en'] as const).includes(action.language as Lang)){
   void i18n.changeLanguage(action.language);return}
  const buttonRect=rectOf(button??null);
  if(action.type==='confirm'&&(action.confirmText||action.payload)){
   void runWithCursor(action.label,buttonRect,
    ()=>void send(action.confirmText??action.label,{display:action.label,payload:action.payload}));
   return}
  if(action.type==='report'){
   void runWithCursor(action.label,buttonRect,()=>void report());return}
  if(action.type==='reload'||action.type==='refresh'){
   // Soft refresh: the section re-reads its data, the page, chat and
   // diagnostics stay. Never a full window reload.
   void runWithCursor(action.label,buttonRect,()=>{
    dispatchSoftRefresh({section:action.section??section,organizationId});
    setMessages(prev=>[...prev,{role:'assistant',text:tourCopy.refreshing}]);
    setOpen(false);setCollapsed(false);
   });
   return}
  if(action.type==='navigate'){
   const path=assistantAnchorPath(action,organizationId);
   if(!path)return;
   // Cursor to the menu item when it is visible; on phones the menu is
   // collapsed, so it presses the action button, then glides to the
   // opened section heading.
   const menuRect=rectOf(tourMenuLink({id:action.section??'',title:action.label,
    text:'',target:action.section??'',path}));
   void runWithCursor(action.label,menuRect??buttonRect,()=>{
    navigate(path);
    setOpen(false);setCollapsed(false);
    requestAnimationFrame(()=>window.scrollTo({top:0,behavior:'smooth'}));
    window.setTimeout(()=>window.scrollTo({top:0,behavior:'smooth'}),350);
    followCursorToHeading(action.label,path);
   });
  }
 }
 function sendWithCursor(text:string,button?:HTMLElement|null){
  const message=text.trim();
  if(!message||busy)return;
  void runWithCursor(copy.send,rectOf(button??null),()=>void send(message));
 }

 const tourOverlay=tour?(()=>{
  const step=tour.steps[tour.index];const last=tour.index>=tour.steps.length-1;
  const load=tourLoad.index===tour.index?tourLoad:{state:'loading' as SectionLoadState,seconds:0};
  const ready=load.state==='ready';
  const collapsed=tourCardCollapsed;
  // The card never covers the highlighted element: placement picks
  // the opposite side of the element, clamped into the viewport. The
  // collapsed plaque is small, so the section and cursor stay visible.
  const placement=tourCardPlacement(tourRect,
   {width:window.innerWidth,height:window.innerHeight},
   collapsed?{width:Math.min(320,window.innerWidth-16),height:104}
    :window.innerWidth<=640?{width:window.innerWidth-16,height:270}:{width:320,height:300});
  const cardStyle={top:placement.top,left:placement.left};
  const goTo=(index:number)=>{
   tourStepStartRef.current={key:'',at:0,readyAt:null};
   setTourAskOpen(false);
   setTourLoad({index,state:'loading',seconds:0,epoch:0});
   setTour({...tour,index});
  };
  const actions=<div className="ai-tour-actions">
   <button type="button" disabled={tour.index===0}
    onClick={()=>goTo(Math.max(0,tour.index-1))}>{tourCopy.back}</button>
   {ready&&<button type="button" aria-pressed={tour.paused}
    onClick={()=>setTour({...tour,paused:!tour.paused})}>
    {tour.paused?<Play size={13}/>:<Pause size={13}/>} {tour.paused?tourCopy.resume:tourCopy.pause}</button>}
   {load.state==='timeout'&&<button type="button" className="is-primary" autoFocus
    onClick={()=>{tourStepStartRef.current={key:'',at:0,readyAt:null};
     setTourLoad(current=>({index:tour.index,state:'loading',seconds:0,epoch:current.epoch+1}))}}>
    {tourCopy.waitMore}</button>}
   {!last&&<button type="button" onClick={()=>goTo(tour.index+1)}>
    {collapsed?tourCopy.next:tourCopy.skipStep}</button>}
   <button type="button" className={ready&&!collapsed?'is-primary':''} autoFocus={ready&&!collapsed}
    onClick={()=>setTour(null)}>{tourCopy.close}</button>
  </div>;
  return <div className="ai-tour" role="dialog" aria-modal="true" aria-label={step.title}>
   {tourRect
    ?<div className="ai-tour-highlight" style={{top:tourRect.top-6,left:tourRect.left-6,
      width:tourRect.width+12,height:tourRect.height+12}}/>
    :<div className="ai-tour-dim" onClick={()=>setTour(null)}/>}
   {ready&&tourKeyRect&&<div className="ai-tour-highlight is-key"
    style={{top:tourKeyRect.top-4,left:tourKeyRect.left-4,
     width:tourKeyRect.width+8,height:tourKeyRect.height+8}}/>}
   <div className={'ai-tour-card'+(collapsed?' is-collapsed':'')} style={cardStyle}>
    <div className="ai-tour-card-head">
     <small>{tourCopy.step(tour.index+1,tour.steps.length)}</small>
     <strong>{ready||load.state==='timeout'?step.title
      :<span role="status"><span className="ai-tour-spinner" aria-hidden="true"/> {tourCopy.loading(step.title,load.seconds)}</span>}</strong>
     <button type="button" className="ai-tour-collapse" aria-expanded={!collapsed}
      onClick={()=>setTourCardCollapsed(!collapsed)}>
      {collapsed?<ChevronUp size={13}/>:<ChevronDown size={13}/>}
      {collapsed?tourCopy.expandHint:tourCopy.collapseHint}</button>
    </div>
    {!collapsed&&<>
     {ready?<>
      <p>{step.text}</p>
      <div className={'ai-tour-progress'+(tour.paused?' is-paused':'')}><span key={tour.index+'-'+String(tour.paused)} style={{animationDuration:(tourAutoAdvanceMs('ready',false,step.text.length)??4200)+'ms'}}/></div>
      {tourAskOpen
       ?<form className="ai-tour-ask" onSubmit={event=>{event.preventDefault();askAboutTourStep()}}>
         <textarea value={tourAsk} rows={1} autoFocus onChange={event=>setTourAsk(event.target.value)}
          onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing){
           event.preventDefault();askAboutTourStep();}}}
          placeholder={tourCopy.askPlaceholder} aria-label={tourCopy.ask} maxLength={500}/>
         <button type="submit" disabled={!tourAsk.trim()}>{tourCopy.askShort}</button>
        </form>
       :<button type="button" className="ai-tour-ask-toggle" aria-expanded={false}
         onClick={()=>setTourAskOpen(true)}>{tourCopy.ask}</button>}
     </>:load.state==='loading'
      ?<p>{tourCopy.loadingWait}</p>
      :<p role="status">{tourCopy.loadTimeout(step.title,load.seconds)}</p>}
    </>}
    {actions}
   </div>
  </div>;
 })():null;
 // One visible pointer: the action cursor wins, otherwise the guide
 // cursor glides between the highlighted heading and key button.
 const guidePoint=!cursor&&tour&&tourCursorRect?cursorTargetPoint(tourCursorRect):null;
 const cursorOverlay=<>
  {guidePoint&&<div className="ai-cursor is-guide" aria-hidden="true"
   style={{transform:`translate(${guidePoint.x}px,${guidePoint.y}px)`}}>
   <MousePointer2 size={26}/></div>}
  {cursor&&<div className={'ai-cursor'+(cursor.phase==='press'?' is-press':'')} aria-hidden="true"
   style={{transform:`translate(${cursor.x}px,${cursor.y}px)`,
    transitionDuration:cursor.durationMs+'ms'}}>
   <MousePointer2 size={26}/>{cursor.phase==='press'&&<span className="ai-cursor-ring"/>}</div>}
  {(cursor||cursorWaiting)&&<div className="ai-cursor-stop">
   <span>{cursorStatus}</span>
   <button type="button" onClick={stopCursor}>{tourCopy.stop}</button>
  </div>}
  <div className="ai-cursor-live" aria-live="polite">{cursorStatus}</div>
 </>;
 if(!open)return <><div className="ai-assistant-dock">
  {!tour&&!tourHidden&&<button type="button" className="ai-tour-button" aria-label={tourCopy.start} title={tourCopy.start} onClick={startTour}>
   <Compass size={17}/><span>{tourCopy.tour}</span></button>}
  <button type="button" data-tour="assistant" className="ai-assistant-fab" aria-label={copy.title} title={copy.title}
   onClick={()=>{setOpen(true);setCollapsed(false)}}>
   <Sparkles size={24}/></button></div>{tourOverlay}{cursorOverlay}</>;
 return <><section className={'ai-assistant-panel'+(collapsed?' is-collapsed':'')} aria-label={copy.title}>
  <header><strong><Sparkles size={17}/> {copy.title}</strong>
   <span className="ai-assistant-header-actions">
    {!collapsed&&<button type="button" className="ai-header-button" onClick={startTour}>
     <Compass size={15}/> {tourCopy.tour}</button>}
    {!collapsed&&<button type="button" className="ai-header-button" aria-pressed={tourHidden}
     aria-label={tourHidden?tourCopy.showTour:tourCopy.hideTour}
     onClick={()=>setTourButtonHidden(!tourHidden)}>
     {tourHidden?<Eye size={15}/>:<EyeOff size={15}/>} {tourHidden?tourCopy.showTourShort:tourCopy.hideTourShort}</button>}
    <button type="button" className="ai-header-button" aria-expanded={!collapsed}
     onClick={()=>setCollapsed(!collapsed)}>
     {collapsed?<ChevronUp size={15}/>:<ChevronDown size={15}/>} {collapsed?copy.expand:copy.collapse}</button>
    <button type="button" className="ai-header-button" onClick={()=>{setOpen(false);setCollapsed(false)}}>
     <X size={15}/> {copy.close}</button>
   </span></header>
  {!collapsed&&<>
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
     {m.actions.map((action,i)=><button key={i} type="button"
      onClick={event=>runAction(action,event.currentTarget)}>{action.label}</button>)}
    </div>}
    {m.quickReplies&&m.quickReplies.length>0&&<div className="ai-assistant-actions">
     {m.quickReplies.map((reply,i)=><button key={i} type="button"
      onClick={event=>sendWithCursor(reply,event.currentTarget)}>{reply}</button>)}
    </div>}
   </div>)}
   {busy&&<p className="ai-assistant-msg is-assistant">{copy.thinking}</p>}
  </div>
  <form className="ai-assistant-form" onSubmit={event=>{event.preventDefault();
    sendWithCursor(draft,event.currentTarget.querySelector<HTMLElement>('.ai-assistant-send'))}}>
   {speechCtor&&<button type="button" className="ai-assistant-voice" aria-label={copy.voice} title={copy.voice}
    aria-pressed={listening} onClick={listen}>
    <Mic size={18}/><span>{listening?copy.listening:copy.voice}</span></button>}
   <textarea ref={inputRef} value={draft} rows={1} onChange={event=>setDraft(event.target.value)}
    onKeyDown={event=>{
     if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing){
      event.preventDefault();
      sendWithCursor(draft,document.querySelector<HTMLElement>('.ai-assistant-send'));
     }
    }}
    placeholder={copy.placeholder} maxLength={2000}/>
   <button type="submit" className="ai-assistant-send" aria-label={copy.send} title={copy.send}
    disabled={busy||!draft.trim()}><Send size={18}/></button>
  </form>
  </>}
 </section>{cursorOverlay}</>;
}
