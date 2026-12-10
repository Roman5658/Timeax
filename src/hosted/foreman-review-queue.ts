import type {FactoryHoursContext,FactoryShift} from './factory-timecards';
import {needsForemanReview} from './factory-worker-notice-domain.ts';
import {nextLocalDate,zonedDateTime} from '../modules/workflows/domain/zoned-time.ts';

export const reviewRequestOpen=(row:FactoryShift)=>'reviewRequestOpen' in row&&row.reviewRequestOpen===true;
export const reviewRequestDeclined=(row:FactoryShift)=>'reviewRequestDeclined' in row&&row.reviewRequestDeclined===true;
export const reviewTarget=(hash:string)=>/^#factory-review-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(hash)?.[1];
export const foremanReviewPath=(organizationId:string)=>'/workspace/'+organizationId+'/factory-timecards?view=review';
export function foremanReviewQueue(context:FactoryHoursContext|undefined,organizationId:string,membershipId:string){
 if(!context||context.role!=='team_leader'||context.organizationId!==organizationId||context.membershipId!==membershipId)return [];
 const sites=new Map(context.sites.filter(site=>site.factoryId===organizationId).map(site=>[site.id,site.name]));
 const assignments=new Map(context.assignments.map(a=>[a.worksiteId+':'+a.agencyId+':'+a.membershipId,a]));
 return context.shifts.flatMap(shift=>{
  if(!needsForemanReview(shift)||reviewRequestDeclined(shift)||shift.data.nfcForemanProposal)return [];
  const assignment=assignments.get(shift.worksite_id+':'+shift.agency_id+':'+shift.membership_id),site=sites.get(shift.worksite_id);
  return assignment&&site?[{shift,assignment,site}]:[];
 }).sort((a,b)=>b.shift.data.localDate.localeCompare(a.shift.data.localDate)||b.shift.data.startTime.localeCompare(a.shift.data.startTime)||a.shift.id.localeCompare(b.shift.id));
}
export type ForemanReviewRow=ReturnType<typeof foremanReviewQueue>[number];
export const foremanPlannedCorrection=(row:FactoryShift)=>reviewRequestOpen(row);
export function foremanProvisionalAllowed(draft:{localDate:string;startTime:string;endTime:string},originalDay:string,now=Date.now()){
 if(draft.localDate!==originalDay)return false;
 const zone='Europe/Warsaw',from=zonedDateTime(draft.localDate,draft.startTime,zone).valueOf();
 const to=zonedDateTime(draft.endTime<draft.startTime?nextLocalDate(draft.localDate):draft.localDate,draft.endTime,zone).valueOf();
 return Number.isFinite(from)&&Number.isFinite(to)&&from<=now&&now<to&&to-from<=24*60*60*1000;
}
export const foremanMayConfirmReview=(row:FactoryShift,now=Date.now())=>Number.isFinite(Date.parse(row.data.endAt))&&Date.parse(row.data.endAt)<=now;
