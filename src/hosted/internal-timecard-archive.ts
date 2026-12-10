import {useEffect,useState} from 'react';
import {readWithRetry} from './retry-read.ts';
import {parseTimecards,timecardCall} from './timecards.ts';

export async function loadInternalLiveContext(org:string,signal:AbortSignal){
 return parseTimecards(await timecardCall(org,'context-live',undefined,signal),org);
}

type Cursor={dateTo:string;id:string};
type ArchiveRow=Cursor&{worksiteId:string;worksiteName:string;dateFrom:string;createdAt:string;paidMinutes:number};
type ArchivePage={organizationId:string;membershipId:string;items:ArchiveRow[];next:Cursor|null};
type Filters={site?:string;from?:string;to?:string};
const id=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
const date=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x);

export function parseInternalArchive(value:unknown,organizationId:string,membershipId:string,filters:Filters,cursor:Cursor|null):ArchivePage{
 const page=value as ArchivePage;
 const newestFirst=(a:Cursor,b:Cursor)=>a.dateTo>b.dateTo||a.dateTo===b.dateTo&&a.id>b.id;
 if(!page||page.organizationId!==organizationId||page.membershipId!==membershipId||!Array.isArray(page.items)||page.items.length>10||
  page.items.some((x,i)=>!x||!id(x.id)||!id(x.worksiteId)||typeof x.worksiteName!=='string'||!date(x.dateFrom)||!date(x.dateTo)||
    x.dateFrom>x.dateTo||typeof x.createdAt!=='string'||!Number.isFinite(Date.parse(x.createdAt))||
    !Number.isSafeInteger(x.paidMinutes)||x.paidMinutes<1||filters.site&&x.worksiteId!==filters.site||
    filters.from&&x.dateTo<filters.from||filters.to&&x.dateFrom>filters.to||
    i>0&&!newestFirst(page.items[i-1],x)||cursor&&!newestFirst(cursor,x)))throw Error('unavailable');
 const last=page.items.at(-1),next=page.next;
 if(next!==null&&(!next||page.items.length!==10||next.id!==last?.id||next.dateTo!==last.dateTo))throw Error('unavailable');
 return page;
}

export function useInternalArchive(organizationId:string,member:string|undefined,revision:number,enabled:boolean,filters:Filters={}){
 const {site,from,to}=filters;
 const key=JSON.stringify([organizationId,member,revision,site,from,to]);
 const [nav,navigate]=useState<{key:string;path:(Cursor|null)[]}>({key:'',path:[null]});
 const [serial,refresh]=useState(0);
 const path=nav.key===key?nav.path:[null];
 const cursor=path.at(-1)??null;
 const request=JSON.stringify([key,cursor,serial]);
 const [state,setState]=useState<{request:string;page?:ArchivePage;error:boolean}>();
 const page=enabled&&state?.request===request?state.page:undefined;
 const error=enabled&&state?.request===request&&state.error;
 useEffect(()=>{
  if(!enabled||!member)return;
  const abort=new AbortController();
  const body={...(site?{worksiteId:site}:{}),...(from&&to?{dateFrom:from,dateTo:to}:{}),
   ...(cursor?{beforeDate:cursor.dateTo,beforeId:cursor.id}:{})};
  void readWithRetry(signal=>timecardCall(organizationId,'archive-list',body,signal)
   .then(value=>parseInternalArchive(value,organizationId,member,{site,from,to},cursor)),abort.signal,1)
   .then(page=>{if(!abort.signal.aborted)setState({request,page,error:false})})
   .catch(()=>{if(!abort.signal.aborted)setState({request,error:true})});
  return()=>abort.abort();
 },[organizationId,member,enabled,request]);
 return {page,error,hasPrevious:path.length>1,previous:()=>navigate({key,path:path.slice(0,-1)}),
  next:()=>{if(page?.next)navigate({key,path:[...path,page.next]})},refresh:()=>refresh(n=>n+1)};
}

export const archivePageWords=(language:string)=>({
 pl:['Poprzednie 10','Następne 10','Nie udało się wczytać archiwum ewidencji.'],
 ru:['Предыдущие 10','Следующие 10','Не удалось загрузить архив табелей.'],
 uk:['Попередні 10','Наступні 10','Не вдалося завантажити архів табелів.'],
 en:['Previous 10','Next 10','Could not load the timesheet archive.'],
} as const)[language.split('-')[0] as 'pl'|'ru'|'uk'|'en']??['Previous 10','Next 10','Could not load the timesheet archive.'];
