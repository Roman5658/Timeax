import {nextLocalDate,zonedDateTime} from '../modules/workflows/domain/zoned-time.ts';
import {connectedShiftIssue} from './connected-shift-window.ts';
import type {FactoryHoursContext,FactoryShift} from './factory-timecards';

type Site=FactoryHoursContext['sites'][number];
type Person=FactoryHoursContext['assignments'][number];
type Candidate={person:Person;shift?:FactoryShift;reason?:'ambiguous-nfc'|'already-recorded'};
type Time={localDate:string;startTime:string;endTime:string};
const key=(agency:string,member:string)=>agency+':'+member;
const warsawDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'});
export const attendanceToday=(now=Date.now())=>warsawDate.format(new Date(now));
export const attendanceIssue=(time:Time,candidate?:Candidate,now=Date.now())=>time.localDate>attendanceToday(now)?'future-connected':
 candidate?.shift?connectedShiftIssue(time,candidate.person,now):connectedShiftIssue(time,{validUntil:candidate?.person.validUntil},now,'worker');
export const hasForemanObservation=(shift:FactoryShift)=>'nfcForemanProposal' in shift.data&&!!shift.data.nfcForemanProposal;
export const hasNfcObservationPermission=(shift:FactoryShift)=>'leaderCanObserveNfc' in shift&&shift.leaderCanObserveNfc===true;
export const canObserveAttendance=(shift:FactoryShift,now=Date.now())=>!shift.sent&&hasNfcObservationPermission(shift)&&
 !!shift.data.nfcTaps&&!hasForemanObservation(shift)&&Number.isFinite(Date.parse(shift.data.endAt))&&Date.parse(shift.data.endAt)<=now;
export function attendanceCandidates(site:Site,day:string,people:Person[],shifts:FactoryShift[],now=Date.now(),time?:Time):Candidate[]{
 const grouped=new Map<string,FactoryShift[]>();
 const zone='Europe/Warsaw';
 const begin=time?zonedDateTime(day,time.startTime,zone).valueOf():NaN;
 const end=time?zonedDateTime(time.endTime<time.startTime?nextLocalDate(day):day,time.endTime,zone).valueOf():NaN;
 for(const shift of shifts){
  if(shift.worksite_id!==site.id)continue;
  const id=key(shift.agency_id,shift.membership_id),list=grouped.get(id);
  if(list)list.push(shift);else grouped.set(id,[shift]);
 }
 return people.filter(person=>person.worksiteId===site.id).flatMap<Candidate>(person=>{
  const rows=grouped.get(key(person.agencyId,person.membershipId))??[];
  const overlaps=(s:FactoryShift)=>s.data.nfcPresence!=='cancelled'&&(time?Date.parse(s.data.startAt)<end&&Date.parse(s.data.endAt)>begin:s.data.localDate===day);
  if(person.nfc===true){
   if(site.nfcPresenceRequired!==true)return [];
   // Do not infer identity when more than one completed pending NFC shift exists for this person/day.
   const dayRows=rows.filter(s=>s.data.localDate===day);
   const pending=dayRows.filter(s=>(s.data.nfcPresence==='pending'||hasNfcObservationPermission(s))&&!!s.data.nfcTaps&&!s.sent);
   return [{person,...(pending.length>1?{reason:'ambiguous-nfc' as const}:pending.length===1&&canObserveAttendance(pending[0],now)?
    {shift:pending[0]}:dayRows.some(s=>!!s.data.nfcTaps)||rows.some(overlaps)?{reason:'already-recorded' as const}:{})}];
  }
  return site.mode==='attendance'?[{person,...(rows.some(overlaps)?{reason:'already-recorded' as const}:{})}]:[];
 });
}
export function candidateKey(candidate:Candidate){return key(candidate.person.agencyId,candidate.person.membershipId)}
export function attendanceOperation(candidate:Candidate,time:Time,operationId:string,reason:string,now=Date.now()){
 if(candidate.reason||attendanceIssue(time,candidate,now))return undefined;
 const {person,shift}=candidate;
 const breakFields=shift?{breakStatus:shift.data.breakStatus,breakMinutes:shift.data.breakMinutes,breakTreatment:shift.data.breakTreatment,comment:shift.data.comment}:
  {breakStatus:'not-taken',breakMinutes:0,breakTreatment:'unpaid',comment:''};
 const body={worksiteId:person.worksiteId,membershipId:person.membershipId,operationId,...time,...breakFields};
 return shift?{action:'presence-observe' as const,expectedState:shift.state,body:{...body,id:shift.id,revision:shift.revision,reason}}:{action:'presence-create' as const,body};
}
export function attendanceReceiptMatches(operation:NonNullable<ReturnType<typeof attendanceOperation>>,receipt:unknown){
 const r=receipt as {id?:string;revision?:number;state?:string;proposalPending?:boolean}|null;
 if(operation.action==='presence-observe')return r?.id===operation.body.id&&r?.revision===operation.body.revision+1&&r?.state===operation.expectedState&&r?.proposalPending===true;
 return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(r?.id??'')&&r?.revision===1&&r?.state==='ready';
}
