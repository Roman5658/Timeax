import {useEffect,useId,useRef,useState} from 'react';
import {journalDate,journalEvents,parseStationaryJournal,type CardJournal} from './stationary-journal-scope';
import {stationaryBreakWords} from './stationary-break-words';
const headings={
 ru:['Время (Варшава)','Работник','Действие','Считывание не означает, что действие подтверждено.','Показать более ранние отметки','К последним отметкам'],
 pl:['Czas (Warszawa)','Pracownik','Czynność','Odczyt karty nie oznacza potwierdzenia czynności.','Pokaż wcześniejsze wpisy','Wróć do najnowszych wpisów'],
 uk:['Час (Варшава)','Працівник','Дія','Зчитування картки не означає підтвердження дії.','Показати попередні відмітки','До найновіших відміток'],
 en:['Time (Warsaw)','Worker','Action','Reading the card does not confirm an action.','Show older entries','Back to latest entries'],
} as const;
export function StationaryCardJournal({cardId,language,read}:{cardId:string;language:string;read:(day:string,signal:AbortSignal,cursor?:string)=>Promise<unknown>}){
 const w=stationaryBreakWords(language),id=useId(),labels=headings[language.split('-')[0] as keyof typeof headings]??headings.en;
 const time=new Intl.DateTimeFormat(language,{timeZone:'Europe/Warsaw',hour:'2-digit',minute:'2-digit',second:'2-digit'});
 const [day,setDay]=useState(journalDate),[journal,J]=useState<CardJournal>(),[state,S]=useState<'idle'|'loading'|'ready'|'error'>('idle');
 const [page,P]=useState(false);
 const current=useRef<AbortController|undefined>(undefined);
 useEffect(()=>()=>current.current?.abort(),[]);
 function chooseDay(value:string){current.current?.abort();current.current=undefined;J(undefined);S('idle');P(false);setDay(value)}
 async function show(cursor?:string){
  if(!day||current.current)return;
  const controller=new AbortController();current.current=controller;S('loading');
  try{
   const v=parseStationaryJournal(await read(day,AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]),cursor),cardId,day);
   if(!controller.signal.aborted){if(cursor&&cursor===v.next)throw Error();J(v);P(!!cursor);S('ready')}
  }catch{if(!controller.signal.aborted)S('error')}
  finally{if(current.current===controller)current.current=undefined}
 }
 return <div aria-busy={state==='loading'}>
  <p>{labels[3]}</p>
  <div className="form-actions"><label className="field-label">{w[16]}<input id={id} type="date" value={day} onChange={e=>chooseDay(e.target.value)}/></label>
   <button type="button" className="button button--outline button--small" disabled={!day||state==='loading'} onClick={()=>void show()}>{w[7]}</button></div>
  {state==='error'&&<p role="alert">{w[9]}</p>}
  {journal&&!journal.items.length&&<p>{w[8]}</p>}
  {journal?.more&&!journal.next&&<p>{w[10]}</p>}
  {!!journal?.items.length&&<div className="monthly-worker-table-wrap">
   <table className="monthly-worker-table"><thead><tr>{labels.slice(0,3).map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{journal.items.map((e,i)=><tr key={e.membershipId+':'+e.at+':'+e.event+':'+i}>
     <td><time dateTime={new Date(e.at).toISOString()}>{time.format(new Date(e.at))}</time></td><th scope="row">{e.name}</th><td>{w[journalEvents[e.event]]}</td>
    </tr>)}</tbody>
   </table></div>}
  {journal?.next&&<button type="button" className="button button--outline button--small" disabled={state==='loading'} onClick={()=>void show(journal.next)}>{labels[4]}</button>}
  {page&&<button type="button" className="button button--outline button--small" disabled={state==='loading'} onClick={()=>void show()}>{labels[5]}</button>}
 </div>;
}
