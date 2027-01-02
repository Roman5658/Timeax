// Ring buffer of recent client load problems for the AI assistant and
// the "report to developer" action. Labels are bounded categories only:
// no URLs with ids, no personal data, no raw error messages.
//
// A snapshot also carries screen context (current section, online /
// offline, cache age when the page or an event actually exposes it) as
// leading info events, because the server accepts a bounded event list
// and drops unknown fields. `diagnosticContextSnapshot` returns the
// same facts as an object for callers that can use the richer shape.
export type DiagnosticEvent={
 kind:'error'|'slow'|'info';label:string;ms:number|null;at:string;
 // Section that was on screen when the event was recorded, so a failed
 // read can be tied to the screen the user was looking at. Bounded
 // section id only, never a URL.
 section?:string;
};
export type DiagnosticContext={
 section?:string;
 online?:boolean;
 cacheAgeMs?:number|null;
};
const LIMIT=20;
const events:DiagnosticEvent[]=[];
let installed=false;
let currentSection:string|undefined;
let lastCacheAgeMs:number|null=null;
let lastCacheAgeAt=0;

const cleanSection=(value:unknown):string|undefined=>
 typeof value==='string'&&/^[a-z][a-z0-9-]{0,40}$/.test(value)?value:undefined;

export function setDiagnosticSection(section:string|undefined){
 currentSection=cleanSection(section);
}
export function noteCacheAge(cacheAgeMs:number){
 if(!Number.isFinite(cacheAgeMs)||cacheAgeMs<0)return;
 lastCacheAgeMs=Math.round(cacheAgeMs);
 lastCacheAgeAt=Date.now();
}
export function recordDiagnostic(kind:DiagnosticEvent['kind'],label:string,ms?:number){
 events.push({kind,label:label.slice(0,80),
  ms:typeof ms==='number'?Math.round(ms):null,
  at:new Date().toISOString(),
  ...(currentSection?{section:currentSection}:{})});
 if(events.length>LIMIT)events.splice(0,events.length-LIMIT);
}

// Cache age is only reported when something really exposes it: a
// `data-cache-age-ms` / `data-cached-at` attribute in the DOM, or a
// `timeax:diagnostic` event carrying `cacheAgeMs`. Never guessed.
function cacheAgeFromDom(now:number):number|null{
 if(typeof document==='undefined')return null;
 const ageEl=document.querySelector('[data-cache-age-ms]');
 const age=ageEl?Number(ageEl.getAttribute('data-cache-age-ms')):NaN;
 if(Number.isFinite(age)&&age>=0)return Math.round(age);
 const atEl=document.querySelector('[data-cached-at]');
 const at=atEl?Date.parse(atEl.getAttribute('data-cached-at')??''):NaN;
 if(Number.isFinite(at)&&at<=now)return now-at;
 return null;
}
export function diagnosticContextSnapshot(context:DiagnosticContext={}){
 const now=Date.now();
 const online=typeof context.online==='boolean'?context.online
  :typeof navigator!=='undefined'?navigator.onLine:true;
 const notedAge=lastCacheAgeMs!==null?lastCacheAgeMs+(now-lastCacheAgeAt):null;
 const cacheAgeMs=typeof context.cacheAgeMs==='number'?Math.round(context.cacheAgeMs)
  :cacheAgeFromDom(now)??notedAge;
 return {
  section:cleanSection(context.section)??currentSection??null,
  online,
  cacheAgeMs:cacheAgeMs!==null&&Number.isFinite(cacheAgeMs)?Math.max(0,Math.round(cacheAgeMs)):null,
  events:[...events],
 };
}
// Coarse device/browser category for support requests (e.g.
// device.iphone.safari): enough for the developer to reproduce, never
// the raw user-agent string or any identifier.
export function deviceLabel():string|null{
 if(typeof navigator==='undefined')return null;
 const ua=navigator.userAgent??'';
 const device=/iPhone/i.test(ua)?'iphone':/iPad/i.test(ua)?'ipad'
  :/Android/i.test(ua)?'android':/Windows/i.test(ua)?'windows'
  :/Macintosh|Mac OS/i.test(ua)?'mac':/Linux/i.test(ua)?'linux':'other';
 const browser=/Edg\//i.test(ua)?'edge':/OPR\//i.test(ua)?'opera'
  :/CriOS|Chrome\//i.test(ua)?'chrome':/FxiOS|Firefox\//i.test(ua)?'firefox'
  :/Safari\//i.test(ua)?'safari':'other';
 return 'device.'+device+'.'+browser;
}
export function diagnosticSnapshot(context:DiagnosticContext={}):DiagnosticEvent[]{
 const snapshot=diagnosticContextSnapshot(context);
 const at=new Date().toISOString();
 const head:DiagnosticEvent[]=[];
 if(snapshot.section)
  head.push({kind:'info',label:'screen:'+snapshot.section,ms:null,at,section:snapshot.section});
 head.push({kind:'info',label:snapshot.online?'network.online':'network.offline',ms:null,at,
  ...(snapshot.section?{section:snapshot.section}:{})});
 if(snapshot.cacheAgeMs!==null)
  head.push({kind:'info',label:'cache.age',ms:snapshot.cacheAgeMs,at,
   ...(snapshot.section?{section:snapshot.section}:{})});
 // Context first, then the newest real events that still fit the bound.
 const device=deviceLabel();
 if(device)head.push({kind:'info',label:device,ms:null,at,
  ...(snapshot.section?{section:snapshot.section}:{})});
 return [...head,...snapshot.events.slice(-(LIMIT-head.length))];
}

// Soft section refresh: re-read the current section without a full page
// reload and without wiping diagnostics or chat state. Existing panels
// already re-read on these change events and on window focus (the wake
// signal they use when the user returns to the tab), and the generic
// assistant event lets any section opt in explicitly.
export const SOFT_REFRESH_EVENTS=[
 'timeax:refresh-section',
 'timeax-assistant-refresh',
 'timeax-timecards-changed',
 'timeax-team-changed',
 'timeax-foreman-review-changed',
 'timeax-foreman-attendance-updated',
] as const;
export function dispatchSoftRefresh(
 detail:{section?:string;organizationId?:string}={},
 target:{dispatchEvent(event:Event):boolean}|undefined=
  typeof window!=='undefined'?window:undefined,
):string[]{
 if(!target)return [];
 const sent:string[]=[];
 for(const name of SOFT_REFRESH_EVENTS){
  const event=typeof CustomEvent!=='undefined'
   ?new CustomEvent(name,{detail:{section:cleanSection(detail.section),
     organizationId:detail.organizationId}})
   :new Event(name);
  target.dispatchEvent(event);
  sent.push(name);
 }
 // Panels that wake on focus re-read their data; this is the same
 // signal as returning to the tab, not a reload.
 target.dispatchEvent(new Event('focus'));
 sent.push('focus');
 recordDiagnostic('info','section.soft-refresh');
 return sent;
}

export function installDiagnostics(){
 if(installed||typeof window==='undefined')return;
 installed=true;
 window.addEventListener('error',()=>recordDiagnostic('error','window.error'));
 window.addEventListener('unhandledrejection',()=>recordDiagnostic('error','unhandled.rejection'));
 window.addEventListener('offline',()=>recordDiagnostic('info','network.offline'));
 window.addEventListener('online',()=>recordDiagnostic('info','network.online'));
 // Opt-in channel for sections/reads to name themselves in diagnostics:
 // dispatch `timeax:diagnostic` with {kind,label,ms,cacheAgeMs}. The
 // label is still bounded and sanitised to a category, never raw text.
 window.addEventListener('timeax:diagnostic',(event:Event)=>{
  const detail=(event as CustomEvent<Record<string,unknown>>).detail??{};
  if(typeof detail.cacheAgeMs==='number')noteCacheAge(detail.cacheAgeMs);
  const label=typeof detail.label==='string'
   ?detail.label.replace(/[^a-zA-Z0-9 .:_/-]/g,'').slice(0,80):'';
  if(!label)return;
  const kind=detail.kind==='error'||detail.kind==='slow'?detail.kind:'info';
  recordDiagnostic(kind,label,typeof detail.ms==='number'?detail.ms:undefined);
 });
}
