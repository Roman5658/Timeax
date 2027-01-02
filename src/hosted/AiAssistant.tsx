import {useEffect,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {ChevronDown,ChevronUp,Compass,Eye,EyeOff,Mic,MousePointer2,Send,Sparkles,X} from 'lucide-react';
import {diagnosticSnapshot,dispatchSoftRefresh,installDiagnostics,setDiagnosticSection} from './assistant-diagnostics';
import {assistantAnchorPath} from './assistant-anchor';
import {applyTourPlan,assessSectionLoad,autoOpenAction,buildTourSteps,cursorTargetPoint,isHelpRequest,isHideTourRequest,isPayslipWalkStep,latchTourLoadState,nextCursorPhase,payslipAskStep,PEOPLE_COPY,PEOPLE_HIGHLIGHT_LIMIT,planCursorMove,replyNeedsPanel,selectPeopleHighlights,tourCardPlacement,tourElementIndex,tourLoadDisplaySeconds,tourNavigationPhases,tourStepUsesHeading,TOUR_COPY,TOUR_ELEMENT_DWELL_MS,type CursorPoint,type CursorRunPhase,type SectionLoadProbe,type SectionLoadState,type TourMenuItem,type TourNavPhase,type TourRect,type TourStep} from './assistant-tour';
import '../styles/ai-assistant.css';

// A programmatic smooth scroll must yield to the person's own touch:
// without this the page feels held for a couple of seconds while the
// animation and the finger fight. One short-lived listener per glide;
// the first touch/wheel stops the animation where it is.
let smoothScrollGuardUntil=0;
function guardSmoothScroll(){
 const until=Date.now()+1200;
 if(until<=smoothScrollGuardUntil)return;
 smoothScrollGuardUntil=until;
 const cancel=()=>{
  window.removeEventListener('touchstart',cancel,true);
  window.removeEventListener('wheel',cancel,true);
  if(Date.now()<smoothScrollGuardUntil)
   window.scrollTo({top:window.scrollY,behavior:'instant' as ScrollBehavior});
 };
 window.addEventListener('touchstart',cancel,{capture:true,passive:true});
 window.addEventListener('wheel',cancel,{capture:true,passive:true});
 window.setTimeout(cancel,1250);
}
function smoothScrollToTop(){
 guardSmoothScroll();
 window.scrollTo({top:0,behavior:'smooth'});
}


// autoOpen+highlight: the assistant itself opens the section, waits for
// it to load, frames the named people's rows and walks the cursor to
// them, with only a small plaque instead of the panel.
type Action={type:'navigate'|'report'|'reload'|'refresh'|'confirm'|'tour'|'language';section?:string;organizationId?:string;month?:string;day?:string;language?:string;label:string;confirmText?:string;payload?:Record<string,unknown>;autoOpen?:boolean;highlight?:string[]};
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
 pl:{title:'Asystent Timeax',aiNote:'Rozmawiasz z asystentem AI — może się mylić. Ważne działania potwierdzasz Ty.',placeholder:'Zapytaj swoimi słowami…',send:'Wyślij',voice:'Mów',listening:'Słucham…',close:'Zamknij',collapse:'Zwiń',expand:'Rozwiń',
  greeting:'Cześć! Zapytaj o godziny, wynagrodzenie, paski wypłat albo dlaczego gabinet się nie otwiera. Możesz mówić głosem. Napisz help, a pokażę panel krok po kroku.',
  failed:'Nie udało się połączyć z asystentem. Spróbuj ponownie za chwilę.',thinking:'Myślę…'},
 ru:{title:'Помощник Timeax',aiNote:'Вы общаетесь с ИИ-помощником — он может ошибаться. Важные действия подтверждаете вы.',placeholder:'Спросите своими словами…',send:'Отправить',voice:'Голосом',listening:'Слушаю…',close:'Закрыть',collapse:'Свернуть',expand:'Развернуть',
  greeting:'Здравствуйте! Спросите про часы, зарплату, расчётные листки или почему не открылся кабинет. Можно голосом. Напишите help — покажу кабинет по шагам.',
  failed:'Не удалось связаться с помощником. Попробуйте ещё раз через минуту.',thinking:'Думаю…'},
 uk:{title:'Помічник Timeax',aiNote:'Ви спілкуєтеся з ШІ-помічником — він може помилятися. Важливі дії підтверджуєте ви.',placeholder:'Запитайте своїми словами…',send:'Надіслати',voice:'Голосом',listening:'Слухаю…',close:'Закрити',collapse:'Згорнути',expand:'Розгорнути',
  greeting:'Вітаю! Запитайте про години, зарплату, розрахункові листки або чому не відкрився кабінет. Можна голосом. Напишіть help — покажу кабінет по кроках.',
  failed:'Не вдалося зв’язатися з помічником. Спробуйте ще раз за хвилину.',thinking:'Думаю…'},
 en:{title:'Timeax assistant',aiNote:'You are talking to an AI assistant — it can make mistakes. You confirm important actions.',placeholder:'Ask in your own words…',send:'Send',voice:'Voice',listening:'Listening…',close:'Close',collapse:'Collapse',expand:'Expand',
  greeting:'Hello! Ask about hours, salary, payslips or why your workspace did not open. You can speak by voice. Type help and I will walk you through the workspace step by step.',
  failed:'Could not reach the assistant. Please try again in a minute.',thinking:'Thinking…'},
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
// Empty-state copy of every section in four languages («Здесь пока
// нет сообщений», «Brak pracowników», «Немає записаних змін», «No
// workers yet»): a new user has no data, and the guide must recognise
// that fast instead of loading what does not exist. Access/connection
// errors are not empty states.
const EMPTY_TEXT=/пока нет|ещё нет|ничего нет|пока пусто|нет (данных|смен|работников|сообщений|уведомлений|записей|часов|листков|табелей|приглашений|заявок|производств|площадок|команд|руководителей|бухгалтеров|подключений|групп|отделов|результатов|черновиков|записанных|запланированных|активных|новых|доступных|назначенных|подтверждённых)|смен нет|поки немає|ще немає|немає (даних|змін|працівників|повідомлень|сповіщень|записів|годин|листків|табелів|запрошень|заявок|виробництв|майданчиків|команд|керівників|бухгалтерів|підключень|груп|відділів|результатів|чернеток|записаних|запланованих|активних|нових|доступних|призначених)|порожньо|brak (danych|zmian|pracowników|wiadomości|powiadomień|wpisów|godzin|rozliczeń|kart|zaproszeń|zgłoszeń|zakładów|zespołów|brygadzistów|księgowych|połączeń|grup|działów|wyników|szkiców|zapisanych|zaplanowanych|aktywnych|nowych|dostępnych|przypisanych|zatwierdzonych)|nie ma (jeszcze )?(zmian|pracowników|wiadomości|powiadomień|godzin|rozliczeń|zakładów|zaproszeń|zgłoszeń|grup|działów|szkiców|zapisanych|zaplanowanych|aktywnych|nowych|dostępnych|przypisanych)|nic tu nie ma|no (data|shifts|workers|messages|notifications|payslips|records|hours|invitations|requests|productions|worksites|teams|results|drafts) yet|nothing (here|saved|recorded) yet|no recorded|no shifts/i;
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
const TOUR_OWN='.ai-tour,.ai-assistant-panel,.ai-people-plaque,.ai-assistant-dock';
function tourHeading(step:TourStep):HTMLElement|null{
 // Steps naming concrete elements/buttons never frame the heading:
 // the rate step framed «Мой кабинет» while talking about the rate
 // (live defect 2027-01-02). No heading target for them at all.
 if(!tourStepUsesHeading(step))return null;
 const marked=document.querySelector<HTMLElement>(`[data-tour-section="${step.target}"]`);
 if(marked&&!marked.closest(TOUR_OWN))return marked;
 if(step.path&&window.location.pathname!==step.path)return null;
 const main=document.querySelector<HTMLElement>('.portal-content')
  ??document.querySelector<HTMLElement>('main');
 if(!main)return null;
 const heading=main.querySelector<HTMLElement>('.page-heading')
  ??main.querySelector<HTMLElement>('h1');
 return heading&&!heading.closest(TOUR_OWN)?heading:null;
}
// The absence step highlights the real absence button in the section
// (there is no data-tour marker on it); text match in four languages,
// never the tour card's own title/buttons.
const ABSENCE_BUTTON=/сообщить об отсутствии|отсутствие|zgłoś nieobecność|nieobecność|повідомити про відсутність|відсутність|report absence|absence/i;
function tourAbsenceButton():HTMLElement|null{
 const main=document.querySelector<HTMLElement>('.portal-content')
  ??document.querySelector<HTMLElement>('main');
 if(!main)return null;
 // Prefer the explicit marker on the real absence form/button; the
 // text match below is only a fallback for unmarked renders.
 const marked=main.querySelector<HTMLElement>('[data-tour-element="absence-send"]')
  ??main.querySelector<HTMLElement>('[data-tour-element="absence-form"]');
 if(marked&&!marked.closest(TOUR_OWN)&&renderedRect(marked))return marked;
 const candidates=[...main.querySelectorAll<HTMLElement>('button,a')]
  .filter(el=>renderedRect(el)&&!el.closest(TOUR_OWN)
   &&ABSENCE_BUTTON.test((el.textContent??'').trim())
   &&(el.textContent??'').trim().length<=60);
 return candidates[0]??null;
}
function tourMenuLink(step:TourStep,any=false):HTMLElement|null{
 if(step.menuTarget){
  // The named menu item is the only target: never fall through to
  // the section link for step.path. The rate item sits low in the
  // menu and is often below the fold while the home link above it
  // is visible — falling through pressed «Мой кабинет» instead of
  // «Рассчитать зарплату» and the rate window never opened (live
  // defect 2027-01-02). Not visible yet means wait/scroll, not a
  // different item.
  const item=document.querySelector<HTMLElement>(`[data-tour="${step.menuTarget}"]`);
  if(item&&!item.closest(TOUR_OWN)&&(any||elementVisible(item)))return item;
  return null;
 }
 const marked=document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
 if(marked&&!marked.closest(TOUR_OWN)&&(any||elementVisible(marked)))return marked;
 if(step.path){
  const link=[...document.querySelectorAll<HTMLElement>('a.portal-nav-link')]
   .find(el=>{try{return new URL((el as HTMLAnchorElement).href).pathname===step.path}catch{return false}});
  if(link&&(any||elementVisible(link)))return link;
 }
 return null;
}
// Only explicit markers are ever highlighted inside a step: the
// element the step text names, carrying data-tour-element. There is
// deliberately no "primary-looking button" fallback — it framed the
// absence button on the «Мой кабинет» step while the text talked
// about the month summary (live defect 2027-01-02). A missing marker
// means honestly no frame for that element, never a foreign button.
function tourStepElement(key:string):HTMLElement|null{
 const el=document.querySelector<HTMLElement>(`[data-tour-element="${key}"]`);
 if(!el||el.closest(TOUR_OWN))return null;
 // Own rendered check, not the people-row threshold: the templates
 // «+» button is 38px wide and must still be highlightable.
 const rect=el.getBoundingClientRect();
 if(rect.width<=0||rect.height<=0)return null;
 const style=window.getComputedStyle(el);
 return style.display==='none'||style.visibility==='hidden'
  ||style.opacity==='0'?null:el;
}
// The «Рассчитать зарплату» drawer the guide opened for the rate
// step: its own × button, so the guide can close it visibly instead
// of leaving it for the person to close by hand mid-tour.
function rateDrawerCloseButton():HTMLElement|null{
 const field=document.querySelector<HTMLElement>('[data-tour-section="personal-rate"]');
 return field?.closest('dialog')?.querySelector<HTMLElement>('header button')??null;
}
function probeTourStep(step:TourStep):{probe:SectionLoadProbe;heading:HTMLElement|null;key:HTMLElement|null}{
 // The assistant button is either on screen or not; the section
 // behind it loading does not block explaining the button.
 if(step.target==='assistant'){
  const button=document.querySelector<HTMLElement>('[data-tour="assistant"]');
  const visible=elementVisible(button);
  return {probe:{hasHeading:visible,hasContent:visible,hasLoadingIndicator:false},
   heading:visible?button:null,key:null};
 }
 const main=document.querySelector<HTMLElement>('.portal-content')??document.querySelector<HTMLElement>('main');
 const onPath=!step.path||window.location.pathname===step.path;
 if(!main||!onPath)
  return {probe:{hasHeading:false,hasContent:false,hasLoadingIndicator:true},heading:null,key:null};
 // Only a VISIBLE spinner/skeleton counts: a hidden busy widget or a
 // stale status node must not hold the tour while the calendar is
 // already on screen.
 const boot=document.querySelector<HTMLElement>('.boot-scene[data-active="true"]');
 const indicator=[boot,...main.querySelectorAll<HTMLElement>(
   '[aria-busy="true"],.route-loading,[class*="skeleton" i],[class*="spinner" i]')]
  .some(el=>el&&elementVisible(el)&&!el.closest(TOUR_OWN));
 const statusLoading=[...main.querySelectorAll<HTMLElement>('[role="status"]')]
  .some(el=>elementVisible(el)&&!el.closest(TOUR_OWN)
   &&LOADING_TEXT.test(el.textContent??''));
 const heading=tourHeading(step);
 const headingText=(heading?.innerText??'').trim();
 // Visible content: rendered tables/calendars/cards/lists/controls, or
 // simply enough visible text beyond the heading. The tour card and
 // panel never count as section content.
 const contentEls=[...main.querySelectorAll<HTMLElement>(
   'table,[role="grid"],[class*="calendar" i],li,input,select,textarea,'
   +'[class*="card"],[class*="panel"],[class*="notice-box"]')]
  .filter(el=>!el.closest(TOUR_OWN)&&renderedRect(el));
 const mainText=[...main.querySelectorAll<HTMLElement>('p,td,th,li,span,div')]
  .filter(el=>!el.closest(TOUR_OWN)&&el.children.length===0)
  .map(el=>(el.innerText??'').trim()).filter(Boolean).join(' ');
 const bodyText=mainText.replace(headingText,'').trim();
 const hasContent=contentEls.length>0||bodyText.length>40;
 // Empty state: a rendered empty-state block, or the section's own
 // «no data yet» copy. The text length guard keeps one empty widget
 // inside a data-filled section from calling the whole section empty.
 const emptyBlock=[...main.querySelectorAll<HTMLElement>(
   '.empty-state,.template-empty,.preview-empty-state')]
  .some(el=>!el.closest(TOUR_OWN)&&renderedRect(el));
 const probe:SectionLoadProbe={
   hasHeading:Boolean(heading&&(headingText.length>0||elementVisible(heading))),
   hasContent,
   hasLoadingIndicator:indicator||statusLoading,
   hasEmptyState:emptyBlock||(EMPTY_TEXT.test(mainText)&&mainText.length<1200),
  };
 if(step.elements?.length){
  // A step naming concrete elements is ready when those elements
  // are really on screen — for the rate step that means the
  // «Рассчитать зарплату» window is open with its field and
  // netto/brutto choice, not that the home behind it loaded. The
  // heading is never the target here. Home keeps its empty-state
  // note and loading indicator; the drawer/panel steps do not wait
  // on a spinner in the section behind them.
  const named=step.elements.filter(name=>tourStepElement(name)).length;
  const isHome=step.id==='home';
  // The absence step lives on the worker home, where the real
  // «Сообщить об отсутствии» button is the whole step: a visible
  // button is loaded immediately, even if an unmarked render has
  // neither absence-form nor absence-send on screen. Waiting for
  // the form markers there timed the step out at 15 s while the
  // button stood in plain sight (live defect 2027-01-02).
  const absenceButton=step.id==='absence'?tourAbsenceButton():null;
  const ready=named>0||Boolean(absenceButton);
  return {probe:{hasHeading:ready,hasContent:ready,
    hasLoadingIndicator:isHome?probe.hasLoadingIndicator:false,
    hasEmptyState:isHome?probe.hasEmptyState:false},
   heading:absenceButton,key:null};
 }
 if(step.target==='absence'){
  // Highlight the real absence button only; if it is not rendered
  // yet, explain with honestly no frame and keep re-measuring —
  // never frame the section heading instead.
  const button=tourAbsenceButton();
  return {probe:{...probe,hasHeading:probe.hasHeading||Boolean(button)},
   heading:button,key:null};
 }
 return {probe,heading,key:null};
}

// --- People highlight candidates -----------------------------------------
// Row/card-like elements of the opened section whose text carries a
// person's name. Rendered-but-below-the-fold rows count: the cursor
// scrolls to each one. The assistant's own plaque/panel and the tour
// never count, and nothing here clicks or edits the page — manual
// editing in the section keeps working under the frames.
function renderedRect(el:HTMLElement):TourRect|null{
 const rect=el.getBoundingClientRect();
 if(rect.width<40||rect.height<16)return null;
 const style=window.getComputedStyle(el);
 if(style.display==='none'||style.visibility==='hidden'||style.opacity==='0')
  return null;
 return {top:rect.top,left:rect.left,width:rect.width,height:rect.height};
}
function peopleCandidates():{candidates:{id:string;text:string;rect:TourRect;visible:boolean}[];byId:Map<string,HTMLElement>}{
 const main=document.querySelector<HTMLElement>('.portal-content')
  ??document.querySelector<HTMLElement>('main');
 const byId=new Map<string,HTMLElement>();
 if(!main)return {candidates:[],byId};
 const collect=(elements:HTMLElement[])=>{
  const out:{id:string;text:string;rect:TourRect;visible:boolean}[]=[];
  elements.forEach((el,index)=>{
   if(el.closest('.ai-assistant-panel,.ai-tour,.ai-people-plaque,.ai-assistant-dock'))return;
   const rect=renderedRect(el);
   const text=(el.innerText??el.textContent??'').trim();
   if(!rect||!text||text.length>900)return;
   const id='people-'+index+'-'+Math.round(rect.top+window.scrollY)+'-'+Math.round(rect.left);
   byId.set(id,el);
   out.push({id,text,rect,visible:true});
  });
  return out;
 };
 const rows=[...main.querySelectorAll<HTMLElement>(
  'tr,li,article,[role="row"],[role="listitem"],'
  +'div[class*="card" i],div[class*="row" i],div[class*="item" i],'
  +'div[class*="worker" i],div[class*="person" i],div[class*="member" i],'
  +'section[class*="card" i],button[class*="card" i],a[class*="card" i]')];
 const candidates=collect(rows);
 return {candidates,byId};
}
// Fallback for sections without row/card markup: the smallest rendered
// element carrying the name still gets a frame, so the person is shown
// instead of honestly reporting "not found" while the name is on screen.
function peopleFallbackCandidates(names:string[]){
 const main=document.querySelector<HTMLElement>('.portal-content')
  ??document.querySelector<HTMLElement>('main');
 if(!main||!names.length)return {candidates:[],byId:new Map<string,HTMLElement>()};
 const elements=[...main.querySelectorAll<HTMLElement>('*')]
  .filter(el=>!el.closest('.ai-assistant-panel,.ai-tour,.ai-people-plaque,.ai-assistant-dock'))
  .slice(0,2500);
 const byId=new Map<string,HTMLElement>();
 const candidates:{id:string;text:string;rect:TourRect;visible:boolean}[]=[];
 elements.forEach((el,index)=>{
  const text=(el.innerText??el.textContent??'').trim();
  if(!text||text.length>300)return;
  const rect=renderedRect(el);
  if(!rect||rect.height>360)return;
  const id='people-fallback-'+index;
  byId.set(id,el);
  candidates.push({id,text,rect,visible:true});
 });
 return {candidates,byId};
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
 // Opaque signed dialogue context (what the assistant did last, no
 // names/sums): round-trips so follow-ups like «а за прошлый?» inherit
 // the previous request. Never rendered.
 const dialogueRef=useRef<unknown>(null);
 const [tour,setTour]=useState<{steps:TourStep[];index:number}|null>(null);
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
 // Real measured card size: placement must use the card as rendered,
 // not a guess — a taller-than-guessed card slid over the highlight.
 const tourCardRef=useRef<HTMLDivElement|null>(null);
 const [tourCardSize,setTourCardSize]=useState<{width:number;height:number}|null>(null);
 useEffect(()=>{
  const el=tourCardRef.current;
  if(!tour||!el)return;
  const measure=()=>{
   const r=el.getBoundingClientRect();
   setTourCardSize(current=>current&&Math.abs(current.width-r.width)<2
    &&Math.abs(current.height-r.height)<2?current:{width:r.width,height:r.height});
  };
  measure();
  const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):null;
  observer?.observe(el);
  return()=>observer?.disconnect();
 },[tour,tourCardCollapsed,tourAskOpen]);
 // Element sequence inside a step: which named element is shown,
 // frozen once the person touches the page themselves.
 const tourElementRef=useRef<{key:string;shown:string;frozen:boolean;closing:boolean}>({key:'',shown:'',frozen:false,closing:false});
 const [tourCursorRect,setTourCursorRect]=useState<TourRect|null>(null);
 // Load state of the current tour step: the card explains a section only
 // after it really loaded; until then it says so, with seconds.
 const [tourLoad,setTourLoad]=useState<{index:number;state:SectionLoadState;seconds:number;epoch:number;empty?:boolean}>(
  {index:-1,state:'loading',seconds:0,epoch:0});
 // Visible navigation path of the current step: menu button -> menu
 // item -> opened section. The explanation waits for 'section'.
 const [tourNav,setTourNav]=useState<{index:number;phase:TourNavPhase}>(
  {index:-1,phase:'section'});
 const [tourRun,setTourRun]=useState(0);
 const tourNavTokenRef=useRef(0);
 const tourNavPhaseRef=useRef<TourNavPhase>('section');
 const tourStepStartRef=useRef<{key:string;at:number;readyAt:number|null;empty?:boolean}>({key:'',at:0,readyAt:null});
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
 // People highlight: the assistant opened a section itself and frames
 // the named people's rows; the guide cursor visits them one by one
 // (at most PEOPLE_HIGHLIGHT_LIMIT), the plaque can stop/close it and
 // reopen the panel. Frames are visual only — the section underneath
 // stays fully editable by hand.
 type PeopleState={label:string;section:string;path:string;names:string[];
  phase:'loading'|'showing'|'done'|'not-found';current:number;stopped:boolean};
 const [people,setPeople]=useState<PeopleState|null>(null);
 const [peopleFound,setPeopleFound]=useState<{name:string;rect:TourRect}[]>([]);
 const [peopleMissing,setPeopleMissing]=useState<string[]>([]);
 const [peopleCursor,setPeopleCursor]=useState<CursorPoint|null>(null);
 const peopleElsRef=useRef<Map<string,HTMLElement>>(new Map());
 const peopleFoundRef=useRef<{name:string;rect:TourRect}[]>([]);
 const peopleMissingRef=useRef<string[]>([]);
 const peopleFallbackAtRef=useRef(0);
 // The assistant asked for a typed rate/deductions: the next free-text
 // answer walks the screen like a payslips step button does.
 const payslipAwaitRef=useRef(false);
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
 function followCursorToHeading(label:string,path:string,selector?:string){
  const token=++cursorFollowRef.current;
  setCursorWaiting(true);
  let tries=0;
  const check=()=>{
   if(cursorFollowRef.current!==token)return;
   const heading=window.location.pathname===path
    ?document.querySelector<HTMLElement>(selector??'.portal-content .page-heading,main h1'):null;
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
 const peopleCopy=PEOPLE_COPY[lang];
 function findPeople(names:string[],allowFallback:boolean){
  const maxArea=window.innerWidth*window.innerHeight*0.75;
  const first=peopleCandidates();
  let picked=selectPeopleHighlights(first.candidates,names,
    {maxArea,limit:names.length});
  let byId=first.byId;
  if(picked.missing.length&&allowFallback){
   peopleFallbackAtRef.current=Date.now();
   const fallback=peopleFallbackCandidates(picked.missing);
   const extra=selectPeopleHighlights(fallback.candidates,picked.missing,
    {maxArea,limit:Math.max(0,names.length-picked.found.length)});
   if(extra.found.length){
    picked={found:[...picked.found,...extra.found],missing:extra.missing};
    byId=new Map([...byId,...fallback.byId]);
   }
  }
  const order=new Map(names.map((name,index)=>[name,index]));
  picked.found.sort((a,b)=>(order.get(a.name)??0)-(order.get(b.name)??0));
  return {found:picked.found.map(pick=>({...pick,el:byId.get(pick.id)??null})),
   missing:picked.missing};
 }
 function applyPeopleFind(names:string[],allowFallback:boolean){
  const result=findPeople(names,allowFallback);
  peopleElsRef.current=new Map(result.found
   .filter(pick=>pick.el).map(pick=>[pick.name,pick.el as HTMLElement]));
  const found=result.found.map(pick=>({name:pick.name,rect:pick.rect}));
  if(JSON.stringify(found)!==JSON.stringify(peopleFoundRef.current)){
   peopleFoundRef.current=found;setPeopleFound(found);
  }
  if(JSON.stringify(result.missing)!==JSON.stringify(peopleMissingRef.current)){
   peopleMissingRef.current=result.missing;setPeopleMissing(result.missing);
  }
  return result;
 }
 // autoOpen navigate: collapse/close the panel, open the section, then
 // (effects below) wait for the load and frame the named people.
 function showPeople(action:Action):boolean{
  const path=assistantAnchorPath(action,organizationId);
  if(!path)return false;
  const names=(action.highlight??[]).map(name=>name.trim()).filter(Boolean).slice(0,12);
  stopCursor();setTour(null);setOpen(false);setCollapsed(false);
  peopleFoundRef.current=[];setPeopleFound([]);
  peopleMissingRef.current=[];setPeopleMissing([]);setPeopleCursor(null);
  navigate(path);
  requestAnimationFrame(smoothScrollToTop);
  setPeople({label:action.label,section:action.section??'',
   path:path.split('?')[0],names,phase:'loading',current:0,stopped:false});
  return true;
 }
 function stopPeople(){
  setPeople(current=>current?{...current,stopped:true}:current);
  setPeopleCursor(null);
 }
 function closePeople(){
  setPeople(null);peopleFoundRef.current=[];setPeopleFound([]);
  peopleMissingRef.current=[];setPeopleMissing([]);
  setPeopleCursor(null);peopleElsRef.current.clear();
 }
 // Wait for the opened section to really load (same probe as the tour),
 // then look for the rows. A load that never settles still gets one
 // honest look after the timeout instead of spinning forever.
 useEffect(()=>{
  if(!people||people.phase!=='loading')return;
  let cancelled=false;let timer=0;
  const started=Date.now();
  const check=()=>{
   if(cancelled)return;
   const onPath=window.location.pathname===people.path;
   const probe=onPath?probeTourStep({id:people.section,title:people.label,
     text:'',target:people.section,path:people.path}).probe
    :{hasHeading:false,hasContent:false,hasLoadingIndicator:true};
   const assessed=assessSectionLoad(probe,Date.now()-started);
   if(onPath&&(assessed.state==='ready'||Date.now()-started>12000)){
    if(!people.names.length){
     setPeople(current=>current?{...current,phase:'done'}:current);return;
    }
    const result=applyPeopleFind(people.names,true);
    setPeople(current=>current
     ?{...current,phase:result.found.length?'showing':'not-found',current:0}
     :current);
    return;
   }
   timer=window.setTimeout(check,300);
  };
  timer=window.setTimeout(check,250);
  return()=>{cancelled=true;window.clearTimeout(timer)};
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[people?.phase,people?.path]);
 // Frames track scrolling, resizing and late/manual edits in the
 // section. Measuring is rAF-throttled (scroll/resize/mutations), no
 // interval: a timer re-measuring layout during the user's scroll
 // was part of the scroll stutter.
 useEffect(()=>{
  if(!people||people.phase==='loading')return;
  let frame=0;
  const measure=()=>{
   frame=0;
   if(window.location.pathname!==people.path)return;
   applyPeopleFind(people.names,Date.now()-peopleFallbackAtRef.current>2000);
  };
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(measure)};
  const observer=new MutationObserver(schedule);
  const main=document.querySelector('main');
  if(main)observer.observe(main,{childList:true,subtree:true});
  window.addEventListener('resize',schedule);
  window.addEventListener('scroll',schedule,true);
  return()=>{if(frame)cancelAnimationFrame(frame);observer.disconnect();
   window.removeEventListener('resize',schedule);
   window.removeEventListener('scroll',schedule,true)};
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[people?.phase,people?.path]);
 // The visible cursor visits the framed people in order, scrolling
 // each row into view first. Stop/Esc ends the walk; frames stay.
 useEffect(()=>{
  if(!people||people.phase!=='showing'||people.stopped)return;
  const found=peopleFoundRef.current;
  if(people.current>=Math.min(PEOPLE_HIGHLIGHT_LIMIT,found.length)){
   setPeople(current=>current&&current.phase==='showing'
    ?{...current,phase:'done'}:current);
   const timer=window.setTimeout(()=>setPeopleCursor(null),900);
   return()=>window.clearTimeout(timer);
  }
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pick=found[people.current];
  const el=peopleElsRef.current.get(pick.name);
  if(!reduced)guardSmoothScroll();
  el?.scrollIntoView({block:'center',behavior:reduced?'auto':'smooth'});
  const timers=[
   window.setTimeout(()=>{
    const rect=(el?renderedRect(el):null)??pick.rect;
    setPeopleCursor(cursorTargetPoint(rect));
   },reduced?60:550),
   window.setTimeout(()=>{
    setPeople(current=>current&&current.phase==='showing'&&!current.stopped
     ?{...current,current:current.current+1}:current);
   },reduced?700:1650),
  ];
  // The person's own touch takes over: stop the walk, frames stay.
  const onTouch=()=>{
   setPeople(current=>current&&current.phase==='showing'
    ?{...current,stopped:true}:current);
   setPeopleCursor(null);
  };
  window.addEventListener('touchstart',onTouch,{capture:true,passive:true});
  return()=>{timers.forEach(timer=>window.clearTimeout(timer));
   window.removeEventListener('touchstart',onTouch,true)};
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[people?.phase,people?.current,people?.stopped]);
 useEffect(()=>{
  if(!people)return;
  const onKey=(e:KeyboardEvent)=>{
   if(e.key!=='Escape')return;
   if(people.phase==='showing'&&!people.stopped)stopPeople();
   else closePeople();
  };
  window.addEventListener('keydown',onKey);
  return()=>window.removeEventListener('keydown',onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[people]);
 function startTour(){
  const steps=buildTourSteps(role,kind,menu,lang,{personalRate});
  if(!steps.length)return;
  closePeople();
  setOpen(false);setCollapsed(false);tourStepStartRef.current={key:'',at:0,readyAt:null};
  setTourRect(null);setTourCursorRect(null);
  setTourNav({index:0,phase:'menu-button'});setTourRun(run=>run+1);
  setTourLoad({index:0,state:'loading',seconds:0,epoch:0});setTour({steps,index:0});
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
     ?{...current,steps:applyTourPlan(current.steps,data.tour,{kind})}:current);
   }).catch(()=>{});
 }
 function askAboutTourStep(){
  if(!tour)return;
  const step=tour.steps[tour.index];
  const question=tourAsk.trim();
  if(!question)return;
  setTourAsk('');
  // No auto-advance: the tour simply waits on this step while the
  // person asks; the resume banner in the panel brings them back.
  setOpen(true);
  void send(question,{payload:{kind:'tour-question',section:step.id,
   menu:menu.map(item=>({section:item.section,label:item.label}))}});
 }
 // Visible navigation path (live defect 2027-01-02: the guide showed
 // already-open pages, the person never saw where they were opened
 // from). On every step the cursor first opens the menu (phones),
 // moves to the section's menu item, presses it — the real menu
 // button and link are clicked, so the section opens through the same
 // path the person would take — and only then does the guide wait for
 // the load and explain the section. No auto-advance timer: the
 // person moves with «Дальше»/«Назад» or closes the guide.
 useEffect(()=>{
  if(!tour)return;
  const step=tour.steps[tour.index];
  const index=tour.index;
  const token=++tourNavTokenRef.current;
  const alive=()=>tourNavTokenRef.current===token;
  const setPhase=(phase:TourNavPhase)=>{
   tourNavPhaseRef.current=phase;setTourNav({index,phase});
  };
  const wait=(ms:number)=>new Promise<void>(resolve=>window.setTimeout(resolve,ms));
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  void (async()=>{
   const menuButton=document.querySelector<HTMLElement>('.portal-mobile-menu');
   const menuAlreadyOpen=Boolean(document.querySelector('.portal-sidebar.is-open'));
   const phases=tourNavigationPhases(step,
    elementVisible(menuButton)&&!menuAlreadyOpen);
   for(const phase of phases){
    if(!alive())return;
    if(phase==='menu-button'&&menuButton){
     setPhase(phase);setTourCursorRect(null);
     setTourRect(rectOf(menuButton));
     const ran=await runWithCursor(
      menuButton.getAttribute('aria-label')||tourCopy.openingMenu,
      rectOf(menuButton),()=>menuButton.click());
     if(!alive())return;
     // Stopping the cursor stops the animation, not the tour: open
     // the menu without it and keep showing the path.
     if(!ran&&!document.querySelector('.portal-sidebar.is-open'))
      menuButton.click();
     // Wait for the item to exist; it may sit below the menu fold
     // (the rate item does) and only becomes visible after the
     // menu-item phase scrolls it into view.
     for(let tries=0;tries<24&&alive()&&!tourMenuLink(step,true);tries++)
      await wait(100);
    }else if(phase==='menu-item'){
     let link=tourMenuLink(step)??tourMenuLink(step,true);
     for(let tries=0;tries<24&&alive()&&!link;tries++){
      await wait(100);
      link=tourMenuLink(step)??tourMenuLink(step,true);
     }
     if(!alive())return;
     if(!link){
      // No visible menu item for this path (e.g. a replaced leader
      // link): open the section directly rather than stall the tour.
      // A menuTarget step (rate window) has no section to navigate
      // to — the probe then honestly times out instead of framing
      // the home heading.
      if(!step.menuTarget&&step.path&&window.location.pathname!==step.path)
       navigate(step.path);
      break;
     }
     if(!reduced)guardSmoothScroll();
     link.scrollIntoView({block:'center',inline:'center',behavior:reduced?'auto':'smooth'});
     await wait(reduced?60:380);
     // The item may start below the menu fold (rate item) or the
     // drawer may still be sliding in: scroll it into the menu's
     // own scroll area until it is really visible before pressing.
     for(let tries=0;tries<16&&alive()&&!rectOf(link);tries++){
      link=tourMenuLink(step,true)??link;
      link.scrollIntoView({block:'center',inline:'center',behavior:'auto'});
      await wait(120);
     }
     if(!alive())return;
     link=tourMenuLink(step)??link;
     if(!rectOf(link)){
      if(step.menuTarget){
       // Still not measurable (menu animation/scroll): press the
       // real item itself rather than abandoning the step on the
       // home screen — the window it opens is what gets shown.
       link.click();
      }else if(step.path&&window.location.pathname!==step.path)
       navigate(step.path);
      break;
     }
     setPhase(phase);setTourCursorRect(null);
     setTourRect(rectOf(link));
     const target=link;
     const ran=await runWithCursor(
      step.menuLabel||(target.textContent??'').trim()||step.title,
      rectOf(target),()=>target.click());
     if(!alive())return;
     if(!ran&&(step.menuTarget||step.path&&window.location.pathname!==step.path))
      target.click();
    }
   }
   if(alive())setPhase('section');
  })();
  return()=>{
   tourNavTokenRef.current++;
   stopCursor();
   // Leaving mid-path (next/back/close) must not strand an open menu
   // over the section.
   if(tourNavPhaseRef.current!=='section'
    &&document.querySelector('.portal-sidebar.is-open'))
    document.querySelector<HTMLElement>('.portal-mobile-close')?.click();
  };
  // tourRun restarts the path for a fresh tour/walk at the same index;
  // step text updates (server plan) must not restart navigation.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[tourRun,tour?.index,tour?.steps[tour.index]?.id]);
 // Probe the opened section: heading + real content and no loading
 // indicator/skeleton means ready. Highlight only the elements the
 // step text names, in order, scrolling to each; steps without named
 // elements frame the heading. The mobile menu is closed for section
 // steps — it would cover the section.
 useEffect(()=>{
  if(!tour){setTourRect(null);setTourCursorRect(null);return}
  let cancelled=false;let scrolled=false;
  const step=tour.steps[tour.index];
  if(tourNav.index!==tour.index||tourNav.phase!=='section'){
   // Still walking the visible menu path: do not close the menu, do
   // not probe/explain the previous section, do not start the load
   // clock. Escape still closes the guide mid-path.
   const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setTour(null)};
   window.addEventListener('keydown',onKey);
   return()=>window.removeEventListener('keydown',onKey);
  }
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
  const measure=():SectionLoadState|null=>{
   if(cancelled)return null;
   closeMenu();
   const {probe,heading}=probeTourStep(step);
   const elapsed=Date.now()-tourStepStartRef.current.at;
   const probed=assessSectionLoad(probe,elapsed);
   if(probed.state==='ready'&&tourStepStartRef.current.readyAt===null){
    tourStepStartRef.current.readyAt=Date.now();
    tourStepStartRef.current.empty=probed.empty;
   }
   // A step that already loaded stays finished: after the guide
   // closes the rate window itself, its elements leave the screen
   // and the probe alone would flip the step back to loading and
   // then to a timeout. No second wait after the drawer closes.
   const assessed=latchTourLoadState(probed,
    tourStepStartRef.current.readyAt!==null,
    tourStepStartRef.current.empty);
   const seconds=tourLoadDisplaySeconds(elapsed);
   setTourLoad(current=>current.index===tour.index&&current.state===assessed.state
    &&current.seconds===seconds&&Boolean(current.empty)===assessed.empty?current
    :{index:tour.index,state:assessed.state,seconds,epoch:current.epoch,empty:assessed.empty});
   const readyFor=tourStepStartRef.current.readyAt
    ?Date.now()-tourStepStartRef.current.readyAt:0;
   if(tourElementRef.current.key!==key)
    tourElementRef.current={key,shown:'',frozen:false,closing:false};
   // Highlight only what the step text talks about: the named
   // elements in order (worker home: hours card, shifts card,
   // preliminary net, calendar), scrolling the page to each in turn.
   // Steps without named elements frame the section heading (or the
   // absence/assistant button the probe returned). An element that
   // is not rendered is skipped; nothing foreign is substituted and
   // a missing target means honestly no frame.
   let primaryEl:HTMLElement|null=null;let elementKey='';
   if(assessed.state==='ready'&&step.elements?.length){
    const found=step.elements
     .map(name=>({name,el:tourStepElement(name)}))
     .filter((item):item is {name:string;el:HTMLElement}=>Boolean(item.el));
    if(found.length){
     const frozenAt=tourElementRef.current.frozen
      ?found.findIndex(item=>item.name===tourElementRef.current.shown):-1;
     const pick=found[frozenAt>=0?frozenAt
      :tourElementIndex(found.length,readyFor)];
     primaryEl=pick.el;elementKey=pick.name;
    }
   }
   if(step.id==='personal-rate'&&assessed.state==='ready'
    &&!tourElementRef.current.frozen&&!tourElementRef.current.closing
    &&readyFor>=Math.max(0,(step.elements?.length??1)-1)*TOUR_ELEMENT_DWELL_MS+1400){
    // Shown the rate field, then the netto/brutto choice briefly:
    // now the guide itself moves to the drawer's ×, presses it
    // visibly and
    // closes the window it opened — the person closes nothing by
    // hand and the tour continues from the home screen. A touch
    // inside the drawer freezes this (they may be typing a rate);
    // leaving the step then still closes it.
    const closeButton=rateDrawerCloseButton();
    if(closeButton&&rectOf(closeButton)){
     tourElementRef.current.closing=true;
     setTourCursorRect(null);
     void runWithCursor(closeButton.getAttribute('aria-label')||tourCopy.close,
      rectOf(closeButton),()=>closeButton.click());
    }
   }
   // Heading fallback only for steps about the section itself.
   // Element/button steps with nothing rendered get honestly no
   // frame — never the heading, never a foreign button. This also
   // covers the rate step after the guide closed the drawer: the
   // frame disappears instead of jumping to «Мой кабинет».
   // Absence/assistant steps: the probe's target is their real
   // button (or null), never the heading.
   if(!primaryEl&&(tourStepUsesHeading(step)
    ||step.id==='absence'||step.id==='assistant'))primaryEl=heading;
   const primary=assessed.state==='ready'?rectOf(primaryEl):null;
   setTourRect(current=>sameRect(current,primary)?current:primary);
   setTourCursorRect(current=>sameRect(current,primary)?current:primary);
   // Scroll the shown element into the space the card will not
   // occupy: on phones the card is a compact bottom sheet, so the
   // element must end above it, never underneath it. Scroll only
   // when the shown element changes (or once for a heading step) —
   // never fight the person's own scroll, and a touch freezes the
   // sequence where it is.
   const elementChanged=elementKey!==''&&tourElementRef.current.shown!==elementKey;
   if(elementKey)tourElementRef.current.shown=elementKey;
   if(primaryEl&&assessed.state==='ready'&&!tourElementRef.current.frozen
    &&(elementChanged||(!elementKey&&!scrolled))){
    if(!elementKey)scrolled=true;
    const r=primaryEl.getBoundingClientRect();
    const reserve=window.innerWidth<=640?(tourCardCollapsed?110:Math.min(260,window.innerHeight*0.42)):90;
    const visibleBottom=window.innerHeight-reserve;
    if(r.top<76||r.top+r.height>visibleBottom){
     const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
     guardSmoothScroll();
     window.scrollBy({top:r.top-84,behavior:reduced?'auto':'smooth'});
    }
   }
   return assessed.state;
  };
  closeMenu();
  measure();
  // Re-probe while the section loads (timeout chain, stops once
  // ready); after that only rAF-throttled scroll/resize re-measures,
  // so no timer fights the user's scroll with layout reads.
  let frame=0;let poll=0;
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;measure()})};
  const pollWhileLoading=()=>{
   if(cancelled)return;
   const state=measure();
   // Keep re-measuring briefly after ready: the target panel/button
   // may render after the section (templates, absence button), and
   // the element sequence walks one named element at a time.
   // While still loading, poll until the honest timeout itself —
   // stopping the poll at 8 s froze the card on «Загружаю… 8 с»
   // and a much later scroll re-measure then reported 99 s against
   // the promised 15-second limit (live defect 2027-01-02).
   const sequenceMs=(step.elements?.length??0)*TOUR_ELEMENT_DWELL_MS+3000;
   const readyAt=tourStepStartRef.current.readyAt;
   if(state==='loading'
    ||(state==='ready'&&(Date.now()-tourStepStartRef.current.at<8000
     ||(readyAt!==null&&Date.now()-readyAt<sequenceMs))))
    poll=window.setTimeout(pollWhileLoading,400);
  };
  poll=window.setTimeout(pollWhileLoading,400);
  window.addEventListener('resize',schedule);
  window.addEventListener('scroll',schedule,true);
  const freezeSequence=(event:Event)=>{
   // Tapping the hint card (collapse, ask, next) is not taking over
   // the page; touching the section/drawer or scrolling is.
   const target=event.target as HTMLElement|null;
   if(target?.closest?.('.ai-tour,.ai-assistant-panel,.ai-assistant-dock'))return;
   if(tourElementRef.current.key===key)tourElementRef.current.frozen=true;
  };
  window.addEventListener('touchstart',freezeSequence,{capture:true,passive:true});
  window.addEventListener('wheel',freezeSequence,{capture:true,passive:true});
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setTour(null)};
  window.addEventListener('keydown',onKey);
  return()=>{cancelled=true;window.clearTimeout(poll);
   if(frame)cancelAnimationFrame(frame);
   window.removeEventListener('resize',schedule);
   window.removeEventListener('scroll',schedule,true);
   window.removeEventListener('touchstart',freezeSequence,true);
   window.removeEventListener('wheel',freezeSequence,true);
   window.removeEventListener('keydown',onKey)};
  // tourLoad.epoch restarts the wait on "wait longer"; other tourLoad
  // changes are outputs of this effect, not inputs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[tour,tourLoad.epoch,tourCardCollapsed,tourNav]);
 const tourWasActiveRef=useRef(false);
 useEffect(()=>{
  const active=Boolean(tour);
  const stepId=tour?.steps[tour.index]?.id;
  if((tourWasActiveRef.current&&!active)||(active&&stepId!=='personal-rate')){
   // Leaving the rate step (or the tour) closes the rate drawer the
   // guide opened, so the modal never strands over the next section.
   rateDrawerCloseButton()?.click();
  }
  tourWasActiveRef.current=active;
 },[tour]);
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
  // (drafts, deductions). The card never covers the shown section, the
  // section stays editable by hand, and stopping the walk (close/Esc)
  // sends nothing extra. The walk runs for the opening request, for
  // every payslips step button (rate-ask/deductions-ask/prepare/
  // keep-rate/skip-deductions) and for the typed rate/deductions the
  // assistant just asked for.
  const payslipWalk=role==='agency_admin'&&(
   isPayslipWalkStep(options?.payload)
   ||(!options?.payload&&payslipAwaitRef.current)
   ||(!options?.payload
    &&/(листки|листк|зарплату\s+всем|paski|wynagrodzenia\s+wszystkim|розрахунков|payslips|payroll)/i.test(message)
    &&/(сделай|подготовь|отправ|рассветн|расч|przygotuj|zrób|wyślij|зроби|підготуй|надішл|prepare|make|send)/i.test(message)));
  if(!options?.payload)payslipAwaitRef.current=false;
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
   if(steps.length){setOpen(false);tourStepStartRef.current={key:'',at:0,readyAt:null};setTourRect(null);setTourCursorRect(null);setTourNav({index:0,phase:'menu-button'});setTourRun(run=>run+1);setTourLoad({index:0,state:'loading',seconds:0,epoch:0});setTour({steps,index:0});}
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
      ...(options?.payload?{action:options.payload}:{}),state:pendingRef.current,
     dialogue:dialogueRef.current})});
   if(!response.ok)throw Error('assistant');
   const data=await response.json() as {text:string;actions?:Action[];quickReplies?:string[];notice?:string;state?:unknown;dialogue?:unknown};
   pendingRef.current=data.state??null;
   if('dialogue' in data)dialogueRef.current=data.dialogue??null;
   // A single language action means the user named the language:
   // switch at once, same as the header switcher. Several language
   // actions are choice buttons and wait for the tap.
   const languageActions=(data.actions??[]).filter(a=>a.type==='language'&&a.language);
   if(languageActions.length===1
    &&(['pl','uk','ru','en'] as const).includes(languageActions[0].language as Lang))
    void i18n.changeLanguage(languageActions[0].language);
   setMessages(prev=>[...prev,{role:'assistant',text:data.text,actions:data.actions,quickReplies:data.quickReplies,notice:data.notice}]);
   payslipAwaitRef.current=(data.actions??[])
    .some(action=>payslipAskStep(action.payload));
   // The panel comes back only when the reply needs typed input, a
   // choice or a confirmation. Otherwise an autoOpen navigate opens
   // the section itself and highlights the named people behind a
   // small plaque; the answer text and its buttons (e.g. «Проверить
   // снова») wait in the panel the plaque reopens.
   const auto=autoOpenAction(data.actions);
   if(auto&&!replyNeedsPanel(data.actions,data.quickReplies)&&showPeople(auto)){
    if(payslipWalk)setTour(null);
   }else if(payslipWalk){setTour(null);setOpen(true);setCollapsed(false);}
  }catch{
   setMessages(prev=>[...prev,{role:'assistant',text:copy.failed}]);
   if(payslipWalk){setTour(null);setOpen(true);setCollapsed(false);}
  }finally{setBusy(false);}
 }

 // A support/report button never sends by itself: it starts the
 // compose scenario, the assistant asks what to write, shows the exact
 // final text and sends only after the user's confirmation.
 function report(action?:Action){
  const lastUser=[...messages].reverse().find(m=>m.role==='user')?.text??'';
  const note=typeof action?.payload?.text==='string'?action.payload.text:lastUser;
  const reason=typeof action?.payload?.reason==='string'?action.payload.reason:'report';
  const label=action?.label??{ru:'Отправить в техподдержку',pl:'Wyślij do wsparcia',uk:'Надіслати в техпідтримку',en:'Send to support'}[lang];
  void send(label,{display:label,
   payload:{kind:'support-compose',reason,text:note}});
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
   void runWithCursor(action.label,buttonRect,()=>report(action));return}
  if(action.type==='reload'||action.type==='refresh'){
   // Soft refresh: the section re-reads its data, the page, chat and
   // diagnostics stay. Never a full window reload.
   void runWithCursor(action.label,buttonRect,()=>{
    dispatchSoftRefresh({section:action.section??section,organizationId});
    setMessages(prev=>[...prev,{role:'assistant',text:tourCopy.refreshing}]);
    setOpen(false);setCollapsed(false);
   });
   return}
  if(action.type==='navigate'&&action.section==='personal-rate'){
   // Open the real rate drawer the way the menu button does, then
   // glide the cursor to the rate field itself.
   const menuItem=document.querySelector<HTMLElement>('[data-tour="personal-rate-menu"]');
   void runWithCursor(action.label,rectOf(menuItem)??buttonRect,()=>{
    menuItem?.click();setOpen(false);setCollapsed(false);
    followCursorToHeading(action.label,window.location.pathname,
     '[data-tour-section="personal-rate"]');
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
    // A navigate carrying people shows the people, not just the
    // section heading — same flow as the server's autoOpen.
    if(action.highlight?.length&&showPeople(action))return;
    navigate(path);
    setOpen(false);setCollapsed(false);
    requestAnimationFrame(smoothScrollToTop);
    window.setTimeout(smoothScrollToTop,350);
    followCursorToHeading(action.label,path,
     action.section==='templates'?'[data-tour-action="templates"]':undefined);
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
  const load=tourLoad.index===tour.index?tourLoad:{state:'loading' as SectionLoadState,seconds:0,empty:false};
  const navigating=tourNav.index!==tour.index||tourNav.phase!=='section';
  const ready=!navigating&&load.state==='ready';
  const collapsed=tourCardCollapsed;
  // The card never covers the highlighted element: placement picks
  // the opposite side of the element, clamped into the viewport. The
  // collapsed plaque is small, so the section and cursor stay visible.
  const placement=tourCardPlacement(tourRect,
   {width:window.innerWidth,height:window.innerHeight},
   tourCardSize??(collapsed?{width:Math.min(420,window.innerWidth-16),height:88}
    :window.innerWidth<=640?{width:window.innerWidth-16,height:220}:{width:420,height:220}));
  const cardStyle={top:placement.top,left:placement.left};
  // Frame and cursor belong to the section element only: if the card
  // would sit over that element, hide frame/cursor for this tick
  // instead of drawing them on the card text.
  const cardRect=tourCardSize?{top:placement.top,left:placement.left,
   width:tourCardSize.width,height:tourCardSize.height}:null;
  const underCard=(rect:TourRect|null)=>Boolean(rect&&cardRect
   &&rect.left<cardRect.left+cardRect.width&&rect.left+rect.width>cardRect.left
   &&rect.top<cardRect.top+cardRect.height&&rect.top+rect.height>cardRect.top);
  const frameRect=underCard(tourRect)?null:tourRect;
  const goTo=(index:number)=>{
   if(step.id==='personal-rate'&&!tourElementRef.current.closing){
    const closeButton=rateDrawerCloseButton();
    if(closeButton&&rectOf(closeButton)){
     // Moving on before the guide closed the drawer itself: press
     // its × visibly first, then continue the tour.
     tourElementRef.current.closing=true;
     void runWithCursor(closeButton.getAttribute('aria-label')||tourCopy.close,
      rectOf(closeButton),()=>closeButton.click())
      .then(()=>window.setTimeout(()=>goTo(index),320));
     return;
    }
   }
   tourStepStartRef.current={key:'',at:0,readyAt:null};
   setTourAskOpen(false);
   setTourCursorRect(null);
   setTourNav({index,phase:'menu-button'});
   setTourLoad({index,state:'loading',seconds:0,epoch:0});
   setTour({...tour,index});
  };
  const actions=<div className="ai-tour-actions">
   {ready&&!collapsed&&!tourAskOpen&&<button type="button" aria-expanded={false}
    onClick={()=>setTourAskOpen(true)}>{tourCopy.askShort}</button>}
   <button type="button" disabled={tour.index===0}
    onClick={()=>goTo(Math.max(0,tour.index-1))}>{tourCopy.back}</button>
   {load.state==='timeout'&&<button type="button" className="is-primary" autoFocus
    onClick={()=>{tourStepStartRef.current={key:'',at:0,readyAt:null};
     setTourLoad(current=>({index:tour.index,state:'loading',seconds:0,epoch:current.epoch+1}))}}>
    {tourCopy.waitMore}</button>}
   {!last&&<button type="button" className="is-primary" autoFocus={ready&&!collapsed}
    onClick={()=>goTo(tour.index+1)}>{tourCopy.next}</button>}
   <button type="button" className={last&&ready&&!collapsed?'is-primary':''}
    autoFocus={last&&ready&&!collapsed}
    onClick={()=>setTour(null)}>{last?tourCopy.done:tourCopy.close}</button>
  </div>;
  return <div className="ai-tour" role="dialog" aria-modal="true" aria-label={step.title}>
   {frameRect&&<div className="ai-tour-highlight" style={{top:frameRect.top-6,left:frameRect.left-6,
      width:frameRect.width+12,height:frameRect.height+12}}/>}
   <div ref={tourCardRef} className={'ai-tour-card'+(collapsed?' is-collapsed':'')} style={cardStyle}>
    <div className="ai-tour-card-head">
     <small>{tourCopy.step(tour.index+1,tour.steps.length)}</small>
     <strong>{step.title}</strong>
     <button type="button" className="ai-tour-collapse" aria-expanded={!collapsed}
      aria-label={collapsed?tourCopy.expandHint:tourCopy.collapseHint}
      title={collapsed?tourCopy.expandHint:tourCopy.collapseHint}
      onClick={()=>setTourCardCollapsed(!collapsed)}>
      {collapsed?<ChevronUp size={13}/>:<ChevronDown size={13}/>}
      {collapsed?tourCopy.expandShort:tourCopy.collapseShort}</button>
    </div>
    {!ready&&load.state!=='timeout'&&<p className="ai-tour-loading" role="status">
     <span className="ai-tour-spinner" aria-hidden="true"/> {navigating
      ?(tourNav.phase==='menu-button'?tourCopy.openingMenu
       :tourCopy.openingSection(step.menuLabel??step.title))
      :tourCopy.loading(step.title,load.seconds)}</p>}
    {!collapsed&&<>
     {ready?<>
      <p>{step.text}{load.empty?' '+tourCopy.emptyNote:''}</p>
      {tourAskOpen
       ?<form className="ai-tour-ask" onSubmit={event=>{event.preventDefault();askAboutTourStep()}}>
         <textarea value={tourAsk} rows={1} autoFocus onChange={event=>setTourAsk(event.target.value)}
          onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing){
           event.preventDefault();askAboutTourStep();}}}
          placeholder={tourCopy.askPlaceholder} aria-label={tourCopy.ask} maxLength={500}/>
         <button type="submit" disabled={!tourAsk.trim()}>{tourCopy.askShort}</button>
        </form>
       :null}
     </>:navigating?null:load.state==='loading'
      ?<p>{tourCopy.loadingWait}</p>
      :<p role="status">{tourCopy.loadTimeout(step.title,load.seconds)}</p>}
    </>}
    {actions}
   </div>
  </div>;
 })():null;
 // One visible pointer: the action cursor wins, otherwise the guide
 // cursor sits on the element the step is currently showing.
 const rawGuidePoint=!cursor&&tour&&tourNav.index===tour.index&&tourNav.phase==='section'&&tourCursorRect?cursorTargetPoint(tourCursorRect):null;
 const guideCardEl=tourCardRef.current;
 const guideCardRect=guideCardEl?.getBoundingClientRect();
 const guidePoint=rawGuidePoint&&guideCardRect
  &&rawGuidePoint.x>guideCardRect.left&&rawGuidePoint.x<guideCardRect.right
  &&rawGuidePoint.y>guideCardRect.top&&rawGuidePoint.y<guideCardRect.bottom
  ?null:rawGuidePoint;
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
 const peopleOverlay=people?(()=>{
  const foundNames=peopleFound.map(pick=>pick.name).join(', ');
  const text=people.phase==='loading'?peopleCopy.opening(people.label)
   :people.phase==='not-found'
    ?peopleCopy.notFound(people.label,peopleMissing.join(', ')||people.names.join(', '))
   :people.stopped
    ?peopleCopy.stopped+(foundNames?' '+peopleCopy.shown(foundNames):'')
   :people.phase==='showing'&&peopleFound.length
    ?peopleCopy.showing(
      peopleFound[Math.min(people.current,peopleFound.length-1)].name,
      Math.min(people.current+1,PEOPLE_HIGHLIGHT_LIMIT,peopleFound.length),
      Math.min(PEOPLE_HIGHLIGHT_LIMIT,peopleFound.length))
   :foundNames?peopleCopy.shown(foundNames):people.label;
  return <>
   {peopleFound.map((pick,index)=><div key={pick.name}
    className={'ai-people-frame'
     +(people.phase==='showing'&&index===people.current?' is-current':'')}
    style={{top:pick.rect.top-4,left:pick.rect.left-4,
     width:pick.rect.width+8,height:pick.rect.height+8}}>
    <span>{pick.name}</span></div>)}
   {peopleCursor&&<div className="ai-cursor is-guide" aria-hidden="true"
    style={{transform:`translate(${peopleCursor.x}px,${peopleCursor.y}px)`}}>
    <MousePointer2 size={26}/></div>}
   {!open&&<div className="ai-people-plaque" role="status">
    <span aria-live="polite">{text}
     {people.phase!=='not-found'&&people.phase!=='loading'&&peopleMissing.length>0
      &&<> {peopleCopy.missingSome(peopleMissing.join(', '))}</>}</span>
    <span className="ai-people-plaque-actions">
     {people.phase==='showing'&&!people.stopped
      &&<button type="button" onClick={stopPeople}>{tourCopy.stop}</button>}
     <button type="button" onClick={()=>{setOpen(true);setCollapsed(false)}}>
      {peopleCopy.openAssistant}</button>
     <button type="button" onClick={closePeople}>{peopleCopy.closeHighlight}</button>
    </span>
   </div>}
  </>;
 })():null;
 if(!open)return <><div className="ai-assistant-dock">
  {!tour&&!tourHidden&&<button type="button" className="ai-tour-button" aria-label={tourCopy.start} title={tourCopy.start} onClick={startTour}>
   <Compass size={17}/><span>{tourCopy.tour}</span></button>}
  <button type="button" data-tour="assistant" className="ai-assistant-fab" aria-label={copy.title} title={copy.title}
   onClick={()=>{setOpen(true);setCollapsed(false)}}>
   <Sparkles size={24}/></button></div>{tourOverlay}{cursorOverlay}{peopleOverlay}</>;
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
  <p className="ai-assistant-ai-note">{copy.aiNote}</p>
  {tour&&<div className="ai-tour-resume">
   <span>{tourCopy.tourPaused}: {tour.steps[tour.index].title}</span>
   <button type="button" onClick={()=>setOpen(false)}>{tourCopy.resumeTour}</button>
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
 </section>{cursorOverlay}{peopleOverlay}</>;
}
