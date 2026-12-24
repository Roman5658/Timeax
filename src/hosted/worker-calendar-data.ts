import type {TimecardContext,ShiftData} from './timecards.ts';
import type {FactoryHoursContext} from './factory-timecards.ts';
import type {TeamContext} from './team-workflow.ts';
import type {ShiftDayMark} from './shift-day-marks.ts';

export type ShiftReviewUnavailable='requested'|'closed'|'unfinished'|'attendance'|'confirmation'|'unavailable';
export type CalendarShift={id:string;dayMark?:ShiftDayMark;site:string;data:ShiftData;status:string;pendingNfcPresence?:boolean;source:'internal'|'factory';revision?:number;worksiteId?:string;editable?:boolean;cancellable?:boolean;canRequestReview?:boolean;reviewRequest?:string;reviewUnavailable?:ShiftReviewUnavailable;pendingCorrection?:boolean;selfRecorded?:boolean;provisional?:boolean;validFrom?:string|null;validUntil?:string|null};
export type CalendarAbsence={id:string;from:string;to:string;site:string};
export type CalendarPlan={id:string;day:string;start:string;end:string;site:string};
export function calendarDate(value:unknown):value is string{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const date=new Date(value+'T12:00:00Z');
 return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value;
}
export function workerCalendarRecords({organizationId,membershipId,internal,factory,team}:{
 organizationId:string;membershipId:string;internal?:TimecardContext;factory?:FactoryHoursContext;team?:TeamContext;
}){
 const same=(v:TimecardContext|FactoryHoursContext|TeamContext|undefined)=>v?.role==='worker'&&v.organizationId===organizationId&&v.membershipId===membershipId;
 const shifts:CalendarShift[]=[];
 const absences:CalendarAbsence[]=[];
 const plans:CalendarPlan[]=[];
 const validShift=(d:ShiftData)=>d&&calendarDate(d.localDate)&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(d.startTime)&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(d.endTime);
 if(internal&&same(internal)){
  const manual=new Set(internal.worksites.filter(w=>w.manualEntry===true).map(w=>w.id));
  const pending=new Set(internal.reviewRequests?.filter(r=>r.state==='pending').map(r=>r.targetShiftId));
  for(const s of internal.shifts)if(s.membershipId===membershipId&&validShift(s.data))
   shifts.push({id:s.id,site:typeof s.worksiteName==='string'?s.worksiteName:'',data:s.data,status:s.state,source:'internal',
    ...(internal.workerShiftEdit===true?{revision:s.revision,worksiteId:s.worksiteId,editable:s.state==='recorded'&&manual.has(s.worksiteId),cancellable:s.state==='recorded'&&s.workerCanCancel===true,pendingCorrection:pending.has(s.id)}:{})});
 }
 if(factory&&same(factory)){
  const names=new Map(factory.sites.map(s=>[s.id,s.name]));
  const assignments=new Map<string,typeof factory.assignments[number]>();
  for(const a of factory.assignments)if(a.membershipId===membershipId&&a.agencyId===organizationId&&!assignments.has(a.worksiteId))assignments.set(a.worksiteId,a);
  for(const s of factory.shifts)if(s.membership_id===membershipId&&s.agency_id===organizationId&&validShift(s.data)){
   const assignment=assignments.get(s.worksite_id);
   const provisional=s.source==='self'&&!s.sent&&s.state==='needs-review'&&s.tentative===true;
   const pendingNfcPresence=s.data.nfcPresence==='pending';
   const ownPending=s.source==='self'&&s.state==='needs-review'&&!s.sent&&!pendingNfcPresence;
   const ownPendingManual=ownPending&&!s.data.nfcTaps;
   const editable=ownPendingManual&&s.workerCanCorrect===true&&!!assignment;
   const cancellable=ownPendingManual&&s.workerCanCancel===true;
   const reviewRequest=typeof s.reviewRequest==='string'&&s.state==='needs-review'&&!s.sent?s.reviewRequest:undefined;
   const canRequestReview=!!assignment&&!s.sent&&!provisional&&!reviewRequest&&!pendingNfcPresence&&s.workerCanRequestReview===true;
   const reviewUnavailable:ShiftReviewUnavailable|undefined=s.source!=='self'||canRequestReview?undefined:
    reviewRequest?'requested':s.sent?'closed':pendingNfcPresence?'attendance':provisional?'unfinished':
    s.state==='needs-confirmation'?'confirmation':'unavailable';
   shifts.push({id:s.id,site:names.get(s.worksite_id)??'',data:s.data,status:s.sent?'sent':s.state,source:'factory',revision:s.revision,worksiteId:s.worksite_id,
    ...(pendingNfcPresence?{pendingNfcPresence:true}:{}),...(canRequestReview?{canRequestReview:true}:{}),...(reviewRequest?{reviewRequest}:{}),...(reviewUnavailable?{reviewUnavailable}:{}),...(ownPending?{selfRecorded:true}:{}),...(provisional?{provisional:true}:{}),...(cancellable?{cancellable:true}:{}),
    ...(editable?{editable:true,validFrom:assignment.validFrom,validUntil:assignment.validUntil}:{})});
  }
 }
 if(team&&same(team)){
  const names=new Map(team.sites.map(s=>[s.id,s.name]));
  for(const e of team.entries){
   const from=e.payload?.dateFrom,to=e.payload?.dateTo;
   if(e.kind==='absence'&&e.state==='active'&&e.sender===membershipId&&e.outgoing===true&&calendarDate(from)&&calendarDate(to)&&from<=to)
    absences.push({id:e.id,from,to,site:e.siteId?names.get(e.siteId)??'':''});
   const {localDate,startTime,endTime}=e.payload??{};
   if(e.kind==='schedule'&&e.state==='active'&&e.outgoing===false&&calendarDate(localDate)&&typeof startTime==='string'&&typeof endTime==='string'
    &&/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime))
     plans.push({id:e.id,day:localDate,start:startTime,end:endTime,site:e.siteId?names.get(e.siteId)??'':''});
  }
 }
 return {shifts,absences,plans};
}
export function workerCalendarTotals(rows:CalendarShift[]){
 const approved=approvedCalendarShifts(rows);
 const confirmed=approved.reduce((n,s)=>n+s.data.paidMinutes,0);
 let recorded=confirmed,estimated=0;
 for(const row of rows){
  if(row.source!=='factory'||!row.selfRecorded||row.status!=='needs-review')continue;
  recorded+=row.data.paidMinutes;
  if(row.provisional)estimated+=row.data.paidMinutes;
 }
 return {recorded,confirmed,estimated};
}
export function approvedCalendarShifts(rows:CalendarShift[]){
 return rows.filter(s=>s.source==='internal'||!s.provisional&&['ready','sent'].includes(s.status));
}
export function calendarDayRecords(day:string,records:ReturnType<typeof workerCalendarRecords>){
 return {shifts:records.shifts.filter(s=>s.data.localDate===day).sort((a,b)=>a.data.startTime.localeCompare(b.data.startTime)),
  absences:records.absences.filter(a=>a.from<=day&&day<=a.to),plans:records.plans.filter(p=>p.day===day).sort((a,b)=>a.start.localeCompare(b.start))};
}


/** Index only the requested month. Absence ranges are clamped to at most 31 dates. */
export function indexCalendarMonth(month:string,records:ReturnType<typeof workerCalendarRecords>){
 const days=new Map<string,ReturnType<typeof calendarDayRecords>>();
 const date=new Date(month+'-01T12:00:00Z');
 if(!calendarDate(month+'-01'))return days;
 const count=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
 for(let n=1;n<=count;n++)days.set(month+'-'+String(n).padStart(2,'0'),{shifts:[],absences:[],plans:[]});
 for(const row of records.shifts)days.get(row.data.localDate)?.shifts.push(row);
 for(const row of records.plans)days.get(row.day)?.plans.push(row);
 for(const row of records.absences)for(const [day,group] of days)if(row.from<=day&&day<=row.to)group.absences.push(row);
 for(const group of days.values()){
  group.shifts.sort((a,b)=>a.data.startTime.localeCompare(b.data.startTime));
  group.plans.sort((a,b)=>a.start.localeCompare(b.start));
 }
 return days;
}
