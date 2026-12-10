const utcDay=86_400_000;
const dateOnly=/^\d{4}-\d{2}-\d{2}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const warsawDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'});
const iso=(ms:number)=>new Date(ms).toISOString().slice(0,10);

export const warsawScheduleDay=(now:Date|number=new Date())=>warsawDate.format(now);
export function scheduleDayPlus(day:string,days:number){
 return iso(Date.parse(day+'T00:00:00Z')+days*utcDay);
}
export function warsawScheduleWeek(day:string){
 if(!dateOnly.test(day))return undefined;
 // Stored localDate is already the Warsaw calendar date of the start. Treat
 // it as civil time here, not as a timestamp subject to DST or browser locale.
 const ms=Date.parse(day+'T00:00:00Z');
 if(!Number.isFinite(ms)||iso(ms)!==day)return undefined;
 const weekday=new Date(ms).getUTCDay();
 const start=ms-((weekday+6)%7)*utcDay;
 const from=iso(start),to=iso(start+6*utcDay);
 return {from,to};
}

export const scheduleBatchId=(raw:unknown)=>typeof raw==='string'&&uuid.test(raw)?raw.toLowerCase():undefined;

type ScheduleRow={id:string;localDate:string;startTime:string;planBatchId?:unknown};
export type ScheduleProgram<T>={key:string;batch:boolean;rows:T[]};
export type ScheduleWeek<T>={from:string;to:string;programs:ScheduleProgram<T>[]};
export function groupScheduleWeeks<T extends ScheduleRow>(entries:readonly T[]):ScheduleWeek<T>[]{
 const weeks=new Map<string,ScheduleWeek<T>>();
 const programs=new Map<string,Map<string,ScheduleProgram<T>>>();
 for(const row of [...entries].sort((a,b)=>a.localDate.localeCompare(b.localDate)||a.startTime.localeCompare(b.startTime)||a.id.localeCompare(b.id))){
  const dates=warsawScheduleWeek(row.localDate);if(!dates)continue;
  const week=weeks.get(dates.from)??{...dates,programs:[]};
  weeks.set(dates.from,week);
  const known=programs.get(dates.from)??new Map<string,ScheduleProgram<T>>();
  programs.set(dates.from,known);
  const batch=scheduleBatchId(row.planBatchId),key=batch?'batch:'+batch:'entry:'+row.id;
  const group=known.get(key);
  if(group)group.rows.push(row);
  else{
   const next={key,batch:!!batch,rows:[row]};
   known.set(key,next);week.programs.push(next);
  }
 }
 return [...weeks.values()];
}

export function scheduleWeekIndex<T>(weeks:readonly ScheduleWeek<T>[],today:string,selected?:string){
 if(!weeks.length)return 0;
 const index=selected===undefined?-1:weeks.findIndex(w=>w.from===selected);
 if(index>=0)return index;
 const next=weeks.findIndex(w=>w.to>=today);
 return next>=0?next:weeks.length-1;
}
