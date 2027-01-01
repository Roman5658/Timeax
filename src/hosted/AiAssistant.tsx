import {useEffect,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {Mic,Send,Sparkles,X} from 'lucide-react';
import {diagnosticSnapshot,installDiagnostics} from './assistant-diagnostics';
import {assistantAnchorPath} from './assistant-anchor';
import '../styles/ai-assistant.css';

type Action={type:'navigate'|'report'|'reload'|'confirm';section?:string;organizationId?:string;month?:string;day?:string;label:string;confirmText?:string;payload?:Record<string,unknown>};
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
  greeting:'Cześć! Zapytaj o godziny, wynagrodzenie, paski wypłat albo dlaczego gabinet się nie otwiera. Możesz mówić głosem. Napisz help, a powiem, co potrafię.',
  failed:'Nie udało się połączyć z asystentem. Spróbuj ponownie za chwilę.',reported:'Zgłoszenie wysłane do programisty. Dziękuję!',
  reportFailed:'Nie udało się wysłać zgłoszenia.',thinking:'Myślę…'},
 ru:{title:'Помощник Timeax',placeholder:'Спросите своими словами…',send:'Отправить',voice:'Голосом',listening:'Слушаю…',close:'Закрыть',
  greeting:'Здравствуйте! Спросите про часы, зарплату, расчётные листки или почему не открылся кабинет. Можно голосом. Напишите help — расскажу, что умею.',
  failed:'Не удалось связаться с помощником. Попробуйте ещё раз через минуту.',reported:'Отчёт отправлен разработчику. Спасибо!',
  reportFailed:'Не удалось отправить отчёт.',thinking:'Думаю…'},
 uk:{title:'Помічник Timeax',placeholder:'Запитайте своїми словами…',send:'Надіслати',voice:'Голосом',listening:'Слухаю…',close:'Закрити',
  greeting:'Вітаю! Запитайте про години, зарплату, розрахункові листки або чому не відкрився кабінет. Можна голосом. Напишіть help — розповім, що вмію.',
  failed:'Не вдалося зв’язатися з помічником. Спробуйте ще раз за хвилину.',reported:'Звіт надіслано розробнику. Дякую!',
  reportFailed:'Не вдалося надіслати звіт.',thinking:'Думаю…'},
 en:{title:'Timeax assistant',placeholder:'Ask in your own words…',send:'Send',voice:'Voice',listening:'Listening…',close:'Close',
  greeting:'Hello! Ask about hours, salary, payslips or why your workspace did not open. You can speak by voice. Type help and I will tell you what I can do.',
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

type MenuItem={section:string;label:string;path?:string};
export function AiAssistant({organizationId,section,menu=[],personalRate}:{organizationId:string;section:string;menu?:MenuItem[];personalRate?:{basis:'gross'|'net';cents:number}}){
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
  setDraft('');if(inputRef.current)inputRef.current.style.height='auto';
  const history=messages.slice(-8).map(m=>({role:m.role,text:m.text}));
  // The bubble shows the human label, never a technical payload.
  setMessages(prev=>[...prev,{role:'user',text:visible(options?.display??message)}]);
  setBusy(true);
  try{
   const response=await fetch('/api/timeax/assistant',{method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({message,language:lang,organizationId,section,history,diagnostics:diagnosticSnapshot(),
     menu:menu.map(item=>({section:item.section,label:item.label})),
     ...(personalRate?{personalRate:{basis:personalRate.basis,cents:personalRate.cents}}:{}),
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

 if(!open)return <div className="ai-assistant-dock">
  <button type="button" className="ai-assistant-fab" aria-label={copy.title} title={copy.title} onClick={()=>setOpen(true)}>
   <Sparkles size={24}/></button></div>;
 return <section className="ai-assistant-panel" aria-label={copy.title}>
  <header><strong><Sparkles size={17}/> {copy.title}</strong>
   <button type="button" aria-label={copy.close} onClick={()=>setOpen(false)}><X size={18}/></button></header>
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
