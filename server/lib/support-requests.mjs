import {randomUUID} from 'node:crypto';

// Support requests sent from the assistant when it cannot do something
// itself. The owner reads them in the admin panel and marks them
// resolved. Only what the user asked, their role/cabinet and the time
// are kept — no names, emails or message history beyond the request.
export const SUPPORT_REQUEST_LIMIT=500;
export const SUPPORT_OPEN_TTL_MS=90*24*60*60*1000;
export const SUPPORT_RESOLVED_TTL_MS=30*24*60*60*1000;
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const ROLES=new Set(['worker','agency_admin','team_leader','factory_admin','accountant']);
const KINDS=new Set(['agency','factory']);
const LANGS=new Set(['pl','ru','uk','en']);
const REASONS=new Set(['unsupported','unknown','loading','report','contact']);
const STATES=new Set(['open','resolved']);
const cleanText=v=>typeof v==='string'?v.replace(/\r\n?/g,'\n').replace(/[^\S\n]+/g,' ')
 .replace(/[\p{Cc}\p{Cf}]/gu,ch=>ch==='\n'?ch:' ').replace(/\n{3,}/g,'\n\n').trim().slice(0,1000):'';
const timestamp=x=>Number.isSafeInteger(x)&&x>=0&&x<=8.64e15;
function parseEntry(e){
 if(!e||!UUID.test(e.id??'')||!timestamp(e.at)||!REASONS.has(e.reason)||!STATES.has(e.state)
  ||typeof e.text!=='string'||!e.text||e.text.length>1000
  ||!(e.role===null||ROLES.has(e.role))||!(e.kind===null||KINDS.has(e.kind))
  ||!(e.language===null||LANGS.has(e.language))
  ||!(e.section===null||typeof e.section==='string'&&/^[a-z-]{1,30}$/.test(e.section))
  ||!(e.accountId===null||UUID.test(e.accountId??''))
  ||!(e.organizationId===null||UUID.test(e.organizationId??''))
  ||!Number.isSafeInteger(e.revision)||e.revision<1
  ||!(e.resolvedAt===null||timestamp(e.resolvedAt)))return null;
 const {id,at,text,reason,role,kind,language,section,accountId,organizationId,state,revision,resolvedAt}=e;
 return {id,at,text,reason,role,kind,language,section,accountId,organizationId,state,revision,resolvedAt};
}
export function normalizeSupportSnapshot(value){
 if(!value||value.version!==1||!Array.isArray(value.entries)||value.entries.length>SUPPORT_REQUEST_LIMIT
  ||!Number.isSafeInteger(value.discarded)||value.discarded<0)return null;
 const entries=value.entries.map(parseEntry);
 if(entries.some(e=>!e)||new Set(entries.map(e=>e.id)).size!==entries.length)return null;
 return {version:1,discarded:value.discarded,entries};
}
export const emptySupportSnapshot=()=>({version:1,discarded:0,entries:[]});
export function createSupportRequests({now=Date.now,storage=null}={}){
 const previous=normalizeSupportSnapshot(storage?.initial);
 let entries=previous?previous.entries:[];
 let discarded=previous?previous.discarded:0;
 const serialise=()=>({version:1,discarded,entries});
 const dirty=()=>{try{storage?.change(serialise)}catch{/* diagnostics must not break requests */}};
 function prune(){
  const current=now();
  const before=entries.length;
  entries=entries.filter(e=>current-(e.state==='resolved'?(e.resolvedAt??e.at):e.at)
   <=(e.state==='resolved'?SUPPORT_RESOLVED_TTL_MS:SUPPORT_OPEN_TTL_MS));
  if(entries.length>SUPPORT_REQUEST_LIMIT){
   // Resolved go first, then the oldest open ones.
   entries.sort((a,b)=>(a.state===b.state?a.at-b.at:a.state==='resolved'?-1:1));
   discarded+=entries.length-SUPPORT_REQUEST_LIMIT;
   entries=entries.slice(entries.length-SUPPORT_REQUEST_LIMIT);
  }
  if(entries.length!==before)dirty();
 }
 prune();
 const view=e=>({...e,at:new Date(e.at).toISOString(),
  resolvedAt:e.resolvedAt===null?null:new Date(e.resolvedAt).toISOString()});
 return {
  add({text,reason='report',role=null,kind=null,language=null,section=null,accountId=null,organizationId=null}={}){
   const entry=parseEntry({id:randomUUID(),at:now(),text:cleanText(text),
    reason:REASONS.has(reason)?reason:'report',
    role:ROLES.has(role)?role:null,kind:KINDS.has(kind)?kind:null,
    language:LANGS.has(language)?language:null,
    section:typeof section==='string'&&/^[a-z-]{1,30}$/.test(section)?section:null,
    accountId:UUID.test(accountId??'')?accountId:null,
    organizationId:UUID.test(organizationId??'')?organizationId:null,
    state:'open',revision:1,resolvedAt:null});
   if(!entry)return null;
   entries.push(entry);prune();dirty();
   return view(entry);
  },
  list(){
   prune();
   const sorted=[...entries].sort((a,b)=>b.at-a.at);
   return {storage:storage?.label()??'process',maxRows:SUPPORT_REQUEST_LIMIT,discarded,
    open:entries.filter(e=>e.state==='open').length,
    resolved:entries.filter(e=>e.state==='resolved').length,
    requests:sorted.map(view)};
  },
  counts(){
   prune();
   return {open:entries.filter(e=>e.state==='open').length,
    resolved:entries.filter(e=>e.state==='resolved').length,
    storage:storage?.label()??'process'};
  },
  changeState(id,revision,state){
   if(!UUID.test(id??'')||!STATES.has(state))return 'invalid';
   const entry=entries.find(e=>e.id===id);
   if(!entry)return 'missing';
   if(entry.revision!==revision)return 'changed';
   if(entry.state!==state){
    entry.state=state;entry.revision++;
    entry.resolvedAt=state==='resolved'?now():null;
    dirty();
   }
   return 'ok';
  },
  flush:()=>storage?.flush()??Promise.resolve(),
 };
}
