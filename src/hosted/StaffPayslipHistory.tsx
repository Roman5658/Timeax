import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useInboxCopy} from './InboxControls';
import {workerLabelText} from './member-label';
import {minutesLabel} from './timecards';
import {payslipMoney} from './PayslipAmounts';
import {loadStaffPublicationHistory,type StaffPublicationHistory} from './staff-payslip-history';
import type {PayContext} from './payslips';

export function StaffPayslipHistory({context,busy,onOpen,accountantLink}:{context:PayContext;busy:boolean;accountantLink?:string;onOpen:(id:string)=>void}){
 const {t}=useTranslation(),paging=useInboxCopy(),tx=(key:string)=>t('canonicalPayslips.'+key);
 const [open,Open]=useState(context.role==='accountant'),[cursors,SetCursors]=useState<string[]>([]),[revision,Retry]=useState(0);
 const [result,Result]=useState<{cursor:string|null;page:StaffPublicationHistory|null}>();
 const cursor=cursors.at(-1)??null,page=result?.cursor===cursor?result?.page:undefined;
 useEffect(()=>{
  if(!open)return;
  const abort=new AbortController();
  Result(undefined);
  void loadStaffPublicationHistory(context,cursor,AbortSignal.any([abort.signal,AbortSignal.timeout(10000)]),accountantLink).then(data=>{
   if(!abort.signal.aborted)Result({cursor,page:data});
  }).catch(()=>{if(!abort.signal.aborted)Result({cursor,page:null})});
  return()=>abort.abort();
 },[context,cursor,open,revision,accountantLink]);
 return <details className="notice-box payslip-publications" open={open} onToggle={event=>Open(event.currentTarget.open)}>
  <summary>{tx('published')}</summary>
  {open&&(!page?<p role={page===null?'alert':'status'}>{t('timecards.'+(page===null?'unavailable':'checking'))}{page===null&&
   <> <button type="button" className="button button--outline button--small" disabled={busy} onClick={()=>Retry(n=>n+1)}>{tx('refresh')}</button></>}</p>:<>
   {!page.items.length&&<p>{tx('nonePublished')}</p>}
   {page.items.map(item=><article key={item.id} className="notice-box">
    <strong>{workerLabelText(item.workerLabel??undefined,t('memberNames.historicalMissing'),t('memberNames.reference'))} · {item.siteName}</strong>
    <p>{item.dateFrom} – {item.dateTo} · {minutesLabel(item.paidMinutes)}</p>
    <p>{tx('issued')}: {new Date(item.issuedAt).toLocaleString()} · {tx('net')}: {payslipMoney(item.netCents)}</p>
    <button type="button" className="button button--outline" disabled={busy} onClick={()=>onOpen(item.id)}>{tx('open')}</button>
   </article>)}
   {(cursors.length>0||page.next!==null)&&<div className="form-actions inbox-pagination" role="group" aria-label={paging.page}>
    <button type="button" className="button button--outline button--small" disabled={busy||!cursors.length}
     onClick={()=>SetCursors(p=>p.slice(0,-1))}>{paging.previous}</button>
    <span aria-live="polite">{paging.page} {cursors.length+1}</span>
    <button type="button" className="button button--outline button--small" disabled={busy||page.next===null}
     onClick={()=>{if(page.next!==null)SetCursors(p=>[...p,page.next!])}}>{paging.next}</button>
   </div>}
  </>)}
 </details>;
}
