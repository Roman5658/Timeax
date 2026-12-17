import {agencyPeriodOverlaps,agencyShiftGroups,weekdays,type AgencyBounds} from './agency-hours-scope.ts';
import type {SetupContext} from './factory-enrollment.ts';
import {scopedReportedAbsences} from './live-timecard-absences.ts';
import type {TeamContext} from './team-workflow.ts';
import {liveTimekeepingReport,type LiveTimekeepingReport} from './timecard-document.ts';
import type {TimecardContext} from './timecards.ts';
import type {WorkerLabel} from './member-label.ts';

const localDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'});
export function productionTimecardExport(context:TimecardContext,setup:SetupContext,team:TeamContext|undefined,siteId:string,bounds:NonNullable<AgencyBounds>,label:(id:string)=>string,workerLabel:(id:string)=>WorkerLabel|undefined,locale:string):LiveTimekeepingReport{
 const org=context.organizationId, member=context.membershipId;
 const site=context.worksites.find(w=>w.id===siteId);
 if(context.role!=='agency_admin'||!site||
  !setup.memberships.some(m=>m.id===member&&m.organizationId===org&&m.role==='agency_admin')||
  !setup.worksites.some(w=>w.id===siteId&&w.ownerId===org&&w.organizationId===org&&w.ownerKind==='agency'))throw Error('denied');
 const workers=new Set(setup.workers.filter(w=>w.organizationId===org).map(w=>w.id));
 const assigned=new Set<string>();
 for(const a of setup.assignments){
  if(a.organizationId!==org||a.worksiteId!==siteId||a.state!=='active'||a.role!=='worker'||!workers.has(a.membershipId))continue;
  const start=Date.parse(a.startsAt),end=a.endsAt?Date.parse(a.endsAt):undefined;
  if(!Number.isFinite(start)||end!==undefined&&(!Number.isFinite(end)||end<=start))continue;
  if(agencyPeriodOverlaps(localDay.format(start),end===undefined?bounds.to:localDay.format(end-1),bounds))assigned.add(a.membershipId);
 }
 const groups=agencyShiftGroups(context.shifts,{site:siteId,bounds,days:weekdays,search:'',worker:'',label,locale});
 const absences=scopedReportedAbsences(team,{organizationId:org,membershipId:member,allowedSiteIds:new Set([siteId]),site:siteId,worker:'',bounds,days:weekdays,search:'',label,language:locale})
  ?.map(a=>({...a,name:label(a.membershipId)}));
 const exportRoster=[...assigned].map(id=>({id,name:label(id)})).sort((a,b)=>a.name.localeCompare(b.name,locale)||a.id.localeCompare(b.id));
 const report=liveTimekeepingReport(context,groups,bounds,site.name,workerLabel,absences);
 if(!report&&!exportRoster.length)throw Error('empty');
 return {...(report??{source:'internal-live',status:'preview',organizationId:org,dateFrom:bounds.from,dateTo:bounds.to,timeZone:context.timeZone,
  paidMinutes:0,grossMinutes:0,rows:[],absences}),worksiteId:site.id,worksiteName:site.name,exportRoster};
}
