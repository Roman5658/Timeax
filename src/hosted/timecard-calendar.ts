import type {ReportRow} from './timecard-document.ts';
import type {VisibleAbsence} from './live-timecard-absences.ts';

type NamedAbsence=VisibleAbsence&{name:string};
export type MonthCell={minutes:number;shifts:number;absent:boolean};
export const EMPTY_MONTH_CELL:Readonly<MonthCell>={minutes:0,shifts:0,absent:false};

// Dates are local shift dates in the report, not UTC timestamps.
export function timecardMonth(month:string,from:string,to:string,rows:readonly ReportRow[],absences:readonly NamedAbsence[],names:ReadonlyMap<string,string>,locale:string){
 const [year,index]=month.split('-').map(Number);
 const days=Array.from({length:new Date(Date.UTC(year,index,0)).getUTCDate()},(_,i)=>{
  const day=month+'-'+String(i+1).padStart(2,'0');
  const weekday=new Date(day+'T12:00:00Z').getUTCDay();
  return {day,weekend:weekday===0||weekday===6,inScope:day>=from&&day<=to};
 });
 const covered=days.filter(d=>d.inScope).map(d=>d.day),eligible=new Set(covered);
 const people=new Map<string,{id:string;name:string;total:number;cells:Map<string,MonthCell>}>();
 function person(id:string,name:string){
  let p=people.get(id);
  if(!p){p={id,name,total:0,cells:new Map()};people.set(id,p)}
  return p;
 }
 function cell(p:ReturnType<typeof person>,day:string){
  let c=p.cells.get(day);
  if(!c){c={...EMPTY_MONTH_CELL};p.cells.set(day,c)}
  return c;
 }
 const totals=new Map<string,number>();
 let total=0;
 for(const row of rows){
  const day=row.data.localDate;if(!eligible.has(day))continue;
  const p=person(row.membershipId,names.get(row.membershipId)??'');
  const c=cell(p,day);c.minutes+=row.data.paidMinutes;c.shifts++;
  p.total+=row.data.paidMinutes;total+=row.data.paidMinutes;
  totals.set(day,(totals.get(day)??0)+row.data.paidMinutes);
 }
 for(const a of absences){
  for(const range of a.ranges){
   if(!covered.length||range.to<covered[0]||range.from>covered[covered.length-1])continue;
   const p=person(a.membershipId,names.get(a.membershipId)??a.name);
   for(const day of covered)if(day>=range.from&&day<=range.to)cell(p,day).absent=true;
  }
 }
 const collator=new Intl.Collator(locale,{numeric:true});
 return {days,workers:[...people.values()].sort((a,b)=>collator.compare(a.name,b.name)||a.id.localeCompare(b.id)),totals,total};
}
