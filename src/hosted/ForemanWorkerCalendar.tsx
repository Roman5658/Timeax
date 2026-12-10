import {useTranslation} from 'react-i18next';
import {factoryMonthBounds} from './factory-monthly-report';
import type {FactoryShift} from './factory-timecards';
import {minutesLabel} from './timecards';

const words={
 pl:{title:'Kalendarz pracownika',all:'Wszystkie zmiany w miesiącu',one:'Zmiany z dnia',hours:'Suma zapisanych godzin',pending:'Wymaga potwierdzenia'},
 ru:{title:'Календарь работника',all:'Все смены месяца',one:'Смены за',hours:'Всего записано часов',pending:'Ждёт подтверждения'},
 uk:{title:'Календар працівника',all:'Усі зміни місяця',one:'Зміни за',hours:'Усього записано годин',pending:'Очікує підтвердження'},
 en:{title:'Worker calendar',all:'All shifts this month',one:'Shifts on',hours:'Total recorded hours',pending:'Awaiting confirmation'},
} as const;
export type ForemanCalendarDay={day:string;minutes:number;count:number;pending:boolean};
export function foremanCalendarDays(month:string,shifts:readonly FactoryShift[]):ForemanCalendarDay[]{
 const bounds=factoryMonthBounds(month);
 if(!bounds)return [];
 const byDate=new Map<string,ForemanCalendarDay>();
 for(let i=1;i<=Number(bounds.to.slice(-2));i++){
  const day=month+'-'+String(i).padStart(2,'0');byDate.set(day,{day,minutes:0,count:0,pending:false});
 }
 for(const s of shifts){
  const cell=byDate.get(s.data.localDate);if(!cell)continue;
  cell.minutes+=s.data.paidMinutes;cell.count++;
  cell.pending||=!s.sent&&(s.tentative===true||s.state!=='ready');
 }
 return [...byDate.values()];
}
export function ForemanWorkerCalendar({month,shifts,day,onDay,onMonth,disabled=false}:{
 month:string;shifts:readonly FactoryShift[];day:string;onDay:(day:string)=>void;onMonth:(month:string)=>void;disabled?:boolean;
}){
 const {t,i18n}=useTranslation(),lang=i18n.resolvedLanguage||i18n.language||'pl';
 const c=words[lang.split('-')[0] as keyof typeof words]??words.pl;
 const cells=foremanCalendarDays(month,shifts);
 if(!cells.length)return null;
 const first=new Date(cells[0].day+'T12:00:00Z'),offset=(first.getUTCDay()+6)%7;
 const weekdays=new Intl.DateTimeFormat(lang,{weekday:'short',timeZone:'UTC'});
 const dates=new Intl.DateTimeFormat(lang,{dateStyle:'long',timeZone:'UTC'});
 const total=cells.reduce((sum,d)=>sum+d.minutes,0);
 return <section className="foreman-worker-calendar" aria-label={c.title}>
  <div className="foreman-worker-calendar__heading">
   <button type="button" className="button button--outline" aria-label={t('workflow.calendar.previous')} disabled={disabled}
    onClick={()=>onMonth(new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()-1,1)).toISOString().slice(0,7))}>‹</button>
   <h3>{c.title} · {new Intl.DateTimeFormat(lang,{month:'long',year:'numeric',timeZone:'UTC'}).format(first)}</h3>
   <button type="button" className="button button--outline" aria-label={t('workflow.calendar.next')} disabled={disabled}
    onClick={()=>onMonth(new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,1)).toISOString().slice(0,7))}>›</button>
  </div>
  <div className="foreman-worker-calendar__grid">
   {Array.from({length:7},(_,i)=><span key={'w'+i} className="foreman-worker-calendar__weekday">{weekdays.format(new Date(Date.UTC(2026,0,5+i,12)))}</span>)}
   {Array.from({length:offset},(_,i)=><span key={'blank'+i} aria-hidden="true"/>)}
   {cells.map(d=><button type="button" key={d.day} className="foreman-worker-calendar__day"
    aria-pressed={day===d.day} data-pending={d.pending||undefined} disabled={disabled}
    aria-label={dates.format(new Date(d.day+'T12:00:00Z'))+(d.count?', '+minutesLabel(d.minutes):'')+(d.pending?', '+c.pending:'')}
    onClick={()=>onDay(day===d.day?'':d.day)}>
    <span>{Number(d.day.slice(-2))}</span>{d.count>0&&<small>{minutesLabel(d.minutes)}{d.pending&&<span aria-hidden="true" className="foreman-worker-calendar__dot"> ·</span>}</small>}
   </button>)}
  </div>
  <p>{c.hours}: <strong>{minutesLabel(total)}</strong></p>
  {day&&<div className="form-actions"><span>{c.one} {dates.format(new Date(day+'T12:00:00Z'))}</span>
   <button type="button" className="button button--outline button--small" disabled={disabled} onClick={()=>onDay('')}>{c.all}</button></div>}
 </section>;
}
