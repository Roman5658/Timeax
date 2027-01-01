// Ring buffer of recent client load problems for the AI assistant and
// the "report to developer" action. Labels are bounded categories only:
// no URLs with ids, no personal data, no raw error messages.
export type DiagnosticEvent={kind:'error'|'slow'|'info';label:string;ms:number|null;at:string};
const LIMIT=20;
const events:DiagnosticEvent[]=[];
let installed=false;
export function recordDiagnostic(kind:DiagnosticEvent['kind'],label:string,ms?:number){
 events.push({kind,label:label.slice(0,80),ms:typeof ms==='number'?Math.round(ms):null,at:new Date().toISOString()});
 if(events.length>LIMIT)events.splice(0,events.length-LIMIT);
}
export function diagnosticSnapshot():DiagnosticEvent[]{return [...events]}
export function installDiagnostics(){
 if(installed||typeof window==='undefined')return;
 installed=true;
 window.addEventListener('error',()=>recordDiagnostic('error','window.error'));
 window.addEventListener('unhandledrejection',()=>recordDiagnostic('error','unhandled.rejection'));
 window.addEventListener('offline',()=>recordDiagnostic('info','network.offline'));
 window.addEventListener('online',()=>recordDiagnostic('info','network.online'));
}
