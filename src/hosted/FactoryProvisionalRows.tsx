import {ShiftEntryTiming} from './ShiftEntryTiming';
import {useState,type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {presencePendingLabel,factoryMonthlyCopy} from './factory-monthly-copy';
export type ProvisionalDisplayRow={id:string;date:string;start:string;end:string;worker:string;worksite?:string;entryTiming?:string;presencePending?:boolean};
export function FactoryProvisionalRows({rows,renderActions}:{rows:readonly ProvisionalDisplayRow[];renderActions?:(id:string)=>ReactNode}){
 const {i18n}=useTranslation(),copy=factoryMonthlyCopy(i18n.resolvedLanguage||i18n.language||'pl');
 const [limit,setLimit]=useState(30);
 if(!rows.length)return null;
 const presence=presencePendingLabel(i18n.resolvedLanguage||i18n.language||'pl');
 const onlyPresence=rows.every(row=>row.presencePending),mixed=rows.some(row=>row.presencePending)&&!onlyPresence;
 const heading=onlyPresence?presence:mixed?copy.sendPending:copy.provisionalTitle;
 return <section className="notice-box" aria-label={heading}>
  <h3>{heading} · {rows.length}</h3>
  {!onlyPresence&&<p>{copy.provisionalHint}</p>}
  <ul>{rows.slice(0,limit).map(row=><li key={row.id}><strong>{row.worker}</strong>{row.worksite?' · '+row.worksite:''} · <time dateTime={row.date}>{row.date}</time> · {row.start}–{row.end} <span className="monthly-record-tag monthly-record-tag--check">{row.presencePending?presence:copy.provisional}</span> <ShiftEntryTiming value={row.entryTiming} language={i18n.resolvedLanguage||i18n.language||'pl'}/>{renderActions?.(row.id)}</li>)}</ul>
  {rows.length>limit&&<button type="button" className="button button--outline button--small" onClick={()=>setLimit(n=>n+30)}>{copy.more}</button>}
 </section>;
}
