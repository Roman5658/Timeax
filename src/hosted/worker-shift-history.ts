import {calendarDate} from './worker-calendar-data.ts';
import type {CalendarShift} from './worker-calendar-data.ts';

export function workerHistoryMonth(value:unknown):value is string{
 return typeof value==='string'&&/^\d{4}-\d{2}$/.test(value)&&calendarDate(value+'-01');
}
export function workerHistoryDays(month:string,{shifts}: {shifts:readonly CalendarShift[]}){
 if(!workerHistoryMonth(month))return [];
 const grouped=new Map<string,CalendarShift[]>();
 for(const shift of shifts){
  const day=shift.data.localDate;
  if(!day.startsWith(month+'-')||!calendarDate(day))continue;
  const items=grouped.get(day)??[];
  items.push(shift);grouped.set(day,items);
 }
 return [...grouped].sort(([a],[b])=>b.localeCompare(a)).map(([day,items])=>({
  day,shifts:items.sort((a,b)=>a.data.startTime.localeCompare(b.data.startTime)),
 }));
}
