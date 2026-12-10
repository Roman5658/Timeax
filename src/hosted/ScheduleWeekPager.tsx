import {useState,type ReactNode} from 'react';
import {groupScheduleWeeks,scheduleWeekIndex,warsawScheduleDay,type ScheduleProgram} from './schedule-weeks';

const copy={
 pl:{week:'Tydzień grafiku',previous:'Wcześniejszy tydzień',next:'Następny tydzień',page:'Tydzień',program:'Grafik',single:'Wpis',older:'Wcześniejszy okres',later:'Następny okres'},
 ru:{week:'Неделя графика',previous:'Предыдущая неделя',next:'Следующая неделя',page:'Неделя',program:'График',single:'Запись',older:'Предыдущий период',later:'Следующий период'},
 uk:{week:'Тиждень графіка',previous:'Попередній тиждень',next:'Наступний тиждень',page:'Тиждень',program:'Графік',single:'Запис',older:'Попередній період',later:'Наступний період'},
 en:{week:'Schedule week',previous:'Previous week',next:'Next week',page:'Week',program:'Schedule',single:'Entry',older:'Previous period',later:'Next period'},
};
export const scheduleWeekWords=(language:string)=>copy[language.split('-')[0] as keyof typeof copy]??copy.en;

export function ScheduleWeekPager<T extends {id:string;localDate:string;startTime:string;planBatchId?:unknown}>({rows,language,empty,renderProgram}:{
 rows:readonly T[];language:string;empty:ReactNode;renderProgram:(program:ScheduleProgram<T>)=>ReactNode;
}){
 const c=scheduleWeekWords(language),[selected,select]=useState<string>();
 const weeks=groupScheduleWeeks(rows),index=scheduleWeekIndex(weeks,warsawScheduleDay(),selected),week=weeks[index];
 if(!week)return <>{empty}</>;
 const format=new Intl.DateTimeFormat(language,{timeZone:'Europe/Warsaw',year:'numeric',month:'short',day:'numeric'});
 const civil=(day:string)=>new Date(day+'T12:00:00Z');
 return <section className="schedule-week-list" aria-label={c.week}>
  <h3 aria-live="polite">{format.formatRange(civil(week.from),civil(week.to))}</h3>
  {weeks.length>1&&<div className="form-actions inbox-pagination" role="group" aria-label={c.week}>
   <button type="button" className="button button--outline button--small" disabled={index===0} onClick={()=>select(weeks[index-1].from)}>{c.previous}</button>
   <span>{c.page} {index+1} / {weeks.length}</span>
   <button type="button" className="button button--outline button--small" disabled={index+1>=weeks.length} onClick={()=>select(weeks[index+1].from)}>{c.next}</button>
  </div>}
  {week.programs.map((program,i)=><section className="notice-box" key={program.key}>
   <h4>{program.batch?c.program:c.single} {i+1}</h4>
   {renderProgram(program)}
  </section>)}
 </section>;
}
