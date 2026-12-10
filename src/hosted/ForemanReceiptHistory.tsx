import {useEffect,useId,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {loadFactoryReceiptPage,type FactoryReceiptCursor} from './factory-receipt-history.ts';
import {returnedTimesheetCopy} from './returned-timesheet-copy';
import {minutesLabel} from './timecards';

type Page=Awaited<ReturnType<typeof loadFactoryReceiptPage>>;
const copy={
 pl:{title:'Wysłane ewidencje',next:'Następne 10',previous:'Poprzednie 10',page:'Strona'},
 en:{title:'Sent timesheets',next:'Next 10',previous:'Previous 10',page:'Page'},
 ru:{title:'Отправленные табели',next:'Следующие 10',previous:'Предыдущие 10',page:'Страница'},
 uk:{title:'Надіслані табелі',next:'Наступні 10',previous:'Попередні 10',page:'Сторінка'},
} as const;

export function ForemanReceiptHistory({organizationId,membershipId,worksiteId,busy,onOpen}:{organizationId:string;membershipId:string;worksiteId:string;busy:boolean;onOpen:(id:string)=>void}){
 const {t,i18n}=useTranslation(),tt=(k:string)=>t('timecards.'+k),ft=(k:string)=>t('factoryHours.'+k);
 const c=copy[(i18n.resolvedLanguage??i18n.language??'pl').split('-')[0] as keyof typeof copy]??copy.pl;
 const heading=useId(),[cursors,setCursors]=useState<(FactoryReceiptCursor|null)[]>([null]),[index,setIndex]=useState(0),[revision,setRevision]=useState(0);
 const [result,setResult]=useState<{key:string;value?:Page;error?:'login'|'denied'|'unavailable'}>();
 const before=cursors[index]??null;
 const requestKey=JSON.stringify([organizationId,membershipId,worksiteId,revision,before]);
 const current=result?.key===requestKey?result:undefined;
 useEffect(()=>{
  const controller=new AbortController();
  void loadFactoryReceiptPage(organizationId,'team_leader',worksiteId?{worksiteId}:{},before,controller.signal).then(value=>{
   if(value.membershipId!==membershipId||value.organizationId!==organizationId||value.role!=='team_leader')throw Error('denied');
   if(!controller.signal.aborted)setResult({key:requestKey,value});
  }).catch((e:unknown)=>{
   const key=e instanceof Error?e.message:'';
   if(!controller.signal.aborted)setResult({key:requestKey,error:key==='login'||key==='denied'?key:'unavailable'});
  });
  return()=>controller.abort();
 },[organizationId,membershipId,worksiteId,before,requestKey]);
 const ready=current?.value;
 return <section className="workflow-stack" aria-labelledby={heading} aria-busy={!current}>
  <h3 id={heading}>{c.title}</h3>
  {!current?<p role="status">{tt('checking')}</p>:current.error?<p role="alert">{tt(current.error)} {current.error==='unavailable'&&
   <button type="button" className="button button--outline button--small" onClick={()=>setRevision(n=>n+1)}>{tt('refresh')}</button>}</p>:null}
  {ready&&!ready.items.length&&<p>{tt('noArchive')}</p>}
  {ready?.items.map(receipt=><article className="notice-box timecards-row" key={receipt.id}>
   <div><h4>{receipt.worksiteName} · {receipt.agencyName}</h4>
    <p>{receipt.dateFrom} – {receipt.dateTo} · {minutesLabel(receipt.paidMinutes)}</p>
    <p>{receipt.agencyApproval==='returned'?returnedTimesheetCopy(i18n.language).returned:ft('sent')}</p>{receipt.returnReason&&<p>{receipt.returnReason}</p>}
   </div>
   <button type="button" className="button button--outline" disabled={busy} onClick={()=>onOpen(receipt.id)}>{tt('open')}</button>
  </article>)}
  {(index>0||ready?.next)&&<nav className="form-actions" aria-label={c.title}>
   <button type="button" className="button button--outline button--small" disabled={!index||busy||!current} onClick={()=>setIndex(i=>Math.max(0,i-1))}>{c.previous}</button>
   <span role="status">{c.page} {index+1}</span>
   <button type="button" className="button button--outline button--small" disabled={busy||!ready?.next} onClick={()=>{
    if(!ready?.next)return;
    const cursor=ready.next;setCursors(old=>[...old.slice(0,index+1),cursor]);setIndex(index+1);
   }}>{c.next}</button>
  </nav>}
 </section>;
}
