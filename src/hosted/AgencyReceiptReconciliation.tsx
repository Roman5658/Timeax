import {useEffect,useState} from 'react';
import {defaultCheckoutDate,factoryActualEnd,type ActualCheckout} from './factory-payroll-checkout';
import type {FactorySnapshot} from './factory-timecards';
const translations={"ru":["Сверка перед расчётом","Эти часы внесли до конца смены. Укажи фактическое время ухода. Остальные строки проверять повторно не нужно.","Конец в табеле","Дата ухода","Фактический конец","Введи время ухода после начала смены. Оно не может быть в будущем или раньше окончания указанного перерыва.","Часы внесены до конца смены"],"pl":["Weryfikacja przed rozliczeniem","Te godziny zapisano przed końcem zmiany. Wpisz faktyczną godzinę wyjścia. Pozostałe wiersze nie wymagają ponownego potwierdzenia.","Koniec w ewidencji","Data wyjścia","Faktyczny koniec","Podaj godzinę wyjścia po rozpoczęciu zmiany. Czas nie może być przyszły ani nie mieścić zapisanej przerwy.","Godziny wpisane przed końcem zmiany"],"uk":["Звірка перед розрахунком","Ці години внесено до кінця зміни. Вкажи фактичний час виходу. Решту рядків не потрібно перевіряти повторно.","Кінець у табелі","Дата виходу","Фактичний кінець","Вкажи час виходу після початку зміни. Він не може бути в майбутньому, а перерва має вміщатися у зміну.","Години внесено до кінця зміни"],"en":["Check before payroll","These hours were entered before the shift ended. Enter the actual checkout time. Other rows don’t require another check.","End on the timesheet","Checkout date","Actual checkout","Enter an elapsed checkout after the shift started, leaving enough time for the recorded break.","Hours entered before checkout"]} as const;
export function receiptReconcileWords(language:string){return translations[language.split('-')[0] as keyof typeof translations]??translations.en}
export function AgencyReceiptReconciliation({rows,language,label,busy,submit,saveLabel}:{rows:FactorySnapshot['rows'];language:string;label:(id:string)=>string;busy:boolean;submit:(value:Record<string,string>)=>void;saveLabel:string}){
 const [entries,E]=useState<Record<string,ActualCheckout>>({}),[now,N]=useState(Date.now);
 const [title,hint,reported,date,actual,error]=receiptReconcileWords(language);
 useEffect(()=>{const timer=window.setInterval(()=>{if(!document.hidden)N(Date.now())},10_000);return()=>window.clearInterval(timer)},[]);
 const shaped=rows.map(row=>{
  const entry=entries[row.id]??{day:defaultCheckoutDate(row),time:''};
  return {row,entry,value:entry.time?factoryActualEnd(row,entry,now):undefined};
 });
 return <form className="timecards-row" onSubmit={e=>{e.preventDefault();if(!busy&&shaped.every(r=>r.value))submit(Object.fromEntries(shaped.map(r=>[r.row.id,r.value!])))}}>
  <h3>{title}</h3><p>{hint}</p>
  {shaped.map(({row,entry,value})=><fieldset key={row.id} disabled={busy}>
   <legend>{row.workerLabel?.name||label(row.membershipId)} · {row.data.localDate}</legend>
   <p>{reported}: {row.data.endTime}</p>
   <div className="timecards-pair">
    <label className="field-label">{date}<input type="date" required value={entry.day} onChange={e=>E({...entries,[row.id]:{...entry,day:e.target.value}})}/></label>
    <label className="field-label">{actual}<input type="time" required value={entry.time} onChange={e=>E({...entries,[row.id]:{...entry,time:e.target.value}})}/></label>
   </div>
   {entry.time&&!value&&<small role="status">{error}</small>}
  </fieldset>)}
  <button type="submit" className="button button--primary" disabled={busy||shaped.some(r=>!r.value)}>{saveLabel}</button>
 </form>
}
