import {useEffect,useRef,useState} from 'react';
import {createCabinetPoll} from './passive-wake';
import {isWorkerLocal} from './worker-enrollment';
import type {WorkerActivityScope} from './agency-worker-activity';

type Cursor={id:string;dateFrom:string;dateTo:string};
type AbsenceItem=Cursor&{siteId:string|null;siteName:string;state:'active'|'cancelled'};
type Page={organizationId:string;membershipId:string;role:'agency_admin';workerId:string;siteId:string|null;items:AbsenceItem[];next:Cursor|null};
const id=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const day=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const compare=(a:Cursor,b:Cursor)=>b.dateFrom.localeCompare(a.dateFrom)||b.dateTo.localeCompare(a.dateTo)||a.id.localeCompare(b.id);
export function parseWorkerAbsencePage(value:unknown,scope:WorkerActivityScope,before:Cursor|null,admin?:string):Page {
 const page=value as Page;
 if(!page||page.organizationId!==scope.organizationId||!id(page.membershipId)||admin!==undefined&&page.membershipId!==admin||page.role!=='agency_admin'||
  page.workerId!==scope.membershipId||page.siteId!==(scope.siteId??null)||!Array.isArray(page.items)||page.items.length>10||
  new Set(page.items.map(row=>row?.id)).size!==page.items.length||
  page.items.some((x,i)=>!x||!id(x.id)||!day(x.dateFrom)||!day(x.dateTo)||x.dateFrom>x.dateTo||!['active','cancelled'].includes(x.state)||
   x.siteId!==null&&!id(x.siteId)||scope.siteId&&x.siteId!==scope.siteId||typeof x.siteName!=='string'||x.siteName.length>500||
   i>0&&compare(page.items[i-1],x)>=0||before&&compare(before,x)>=0))throw Error('unavailable');
 const last=page.items.at(-1),next=page.next;
 if(next!==null&&(!next||page.items.length!==10||next.id!==last?.id||next.dateFrom!==last.dateFrom||next.dateTo!==last.dateTo))throw Error('unavailable');
 return page;
}
export async function workerAbsencePage(scope:WorkerActivityScope,before:Cursor|null,signal:AbortSignal,admin?:string) {
 if(location.protocol!=='https:'&&!isWorkerLocal())throw Error('closed');
 const response=await fetch('/api/team/'+scope.organizationId+'/worker-absence-page',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({workerId:scope.membershipId,siteId:scope.siteId??null,before})});
 if(!response.ok||response.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error('unavailable');
 return parseWorkerAbsencePage(await response.json(),scope,before,admin);
}
/** Only the visible 10 rows; key changes invalidate in-flight results before paint. */
export function useWorkerAbsencePage(scope:WorkerActivityScope,enabled:boolean,admin?:string){
 const {organizationId,membershipId,siteId}=scope;
 const key=JSON.stringify([organizationId,membershipId,siteId,admin]);
 const [nav,navigate]=useState<{key:string;path:(Cursor|null)[]}>({key:'',path:[null]});
 const [serial,refresh]=useState(0);
 const path=nav.key===key?nav.path:[null],before=path.at(-1)??null;
 const pageKey=JSON.stringify([key,before]),request=JSON.stringify([pageKey,serial]);
 const [state,setState]=useState<{pageKey:string;page?:Page;error:boolean}>();
 const loading=useRef(false);
 const page=enabled&&state?.pageKey===pageKey?state.page:undefined,error=enabled&&state?.pageKey===pageKey&&state.error;
 useEffect(()=>{
  if(!enabled)return;
  const abort=new AbortController();loading.current=true;
  setState(prior=>prior?.pageKey===pageKey&&prior.page?prior:undefined);
  const fail=()=>{if(!abort.signal.aborted)setState({pageKey,error:true})};
  const timer=window.setTimeout(()=>{fail();abort.abort();loading.current=false},8500);
  void workerAbsencePage({organizationId,membershipId,siteId},before,abort.signal,admin)
   .then(page=>{if(!abort.signal.aborted)setState({pageKey,page,error:false})})
   .catch(fail).finally(()=>{window.clearTimeout(timer);if(!abort.signal.aborted)loading.current=false});
  return()=>{window.clearTimeout(timer);abort.abort();loading.current=false};
 },[organizationId,membershipId,siteId,admin,enabled,request]);
 useEffect(()=>{
  if(!enabled)return;
  const changed=()=>refresh(n=>n+1),poll=createCabinetPoll(changed,()=>!document.hidden&&!loading.current&&navigator.onLine!==false);
  // Preserve the open cabinet's passive refresh behavior with only one page.
  const interval=window.setInterval(poll.tick,30000);
  window.addEventListener('timeax-team-changed',changed);window.addEventListener('focus',poll.wake);window.addEventListener('online',poll.wake);
  document.addEventListener('visibilitychange',poll.wake);window.addEventListener('pointerdown',poll.interact);window.addEventListener('keydown',poll.interact);
  return()=>{window.clearInterval(interval);window.removeEventListener('timeax-team-changed',changed);window.removeEventListener('focus',poll.wake);window.removeEventListener('online',poll.wake);
   document.removeEventListener('visibilitychange',poll.wake);window.removeEventListener('pointerdown',poll.interact);window.removeEventListener('keydown',poll.interact);};
 },[enabled]);
 return {page,error,hasPrevious:path.length>1,previous:()=>navigate({key,path:path.slice(0,-1)}),next:()=>{if(page?.next)navigate({key,path:[...path,page.next]})},refresh:()=>refresh(n=>n+1)};
}
