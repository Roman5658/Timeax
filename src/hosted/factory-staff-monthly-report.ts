import {factoryMonthBounds} from './factory-monthly-report.ts';
import type {FactoryHoursContext} from './factory-timecards.ts';
import {isFactoryRowChecked,timecardRowOrder,timecardTotals,type FactoryMonthlyReport,type ReportRow} from './timecard-document.ts';
import type {WorkerLabel} from './member-label.ts';

type FactoryStaffReportOptions={
 role:'factory_admin'|'team_leader';
 organizationId:string;
 membershipId:string;
 month:string;
 title:string;
 siteId?:string;
 workerMembershipId?:string;
 workerMembershipIds?:readonly string[];
 agencyId?:string;
 range?:{from:string;to:string};
 resolveWorkerName:(id:string)=>string|undefined;
};

/** Project only the role-scoped factory-hours response for the signed-in member.
 * Archive receipts can include workers no longer on the current roster. The
 * server, not a client roster or label list, authorizes receipt and shift rows. */
export function buildFactoryStaffMonthlyReport(context:FactoryHoursContext,options:FactoryStaffReportOptions):FactoryMonthlyReport|undefined{
 const {role,organizationId,membershipId,month,title,siteId,workerMembershipId,workerMembershipIds,agencyId,range,resolveWorkerName}=options;
 const monthBounds=factoryMonthBounds(month),bounds=range??monthBounds;
 if(!monthBounds||!bounds||bounds.from<monthBounds.from||bounds.to>monthBounds.to||bounds.from>bounds.to||(role!=='factory_admin'&&role!=='team_leader')||context.role!==role||
  context.organizationId!==organizationId||context.membershipId!==membershipId||
  role==='factory_admin'&&context.factoryAdminRead!==true)return;

 const sites=new Map(context.sites.filter(site=>site.factoryId===organizationId&&(!siteId||site.id===siteId)).map(site=>[site.id,site.name]));
 if(!sites.size)return;
 // The factory-admin response has no agency directory; each row is scoped by
 // the server's own-site, active agency grant and worker history constraints.
 const leaderAgencies=new Set(role==='team_leader'?context.agencies.map(agency=>agency.worksiteId+':'+agency.id):[]);
 const canView=(site:string,agency:string)=>sites.has(site)&&(!agencyId||agencyId===agency)&&(role==='factory_admin'||leaderAgencies.has(site+':'+agency));
 const selected=workerMembershipIds&&new Set(workerMembershipIds);
 const matches=(day:string,worker:string)=>day>=bounds.from&&day<=bounds.to&&(!workerMembershipId||worker===workerMembershipId)&&(!selected||selected.has(worker));
 const names=new Map<string,WorkerLabel|undefined>();
 const getLabel=(id:string)=>{
  if(!names.has(id)){
   const name=resolveWorkerName(id)?.trim();
   names.set(id,name?{name,reference:null,revision:null,source:'current'}:undefined);
  }
  return names.get(id);
 };
 const byId=new Map<string,{row:ReportRow;provisional:boolean;archived:boolean}>();
 const remember=(row:ReportRow,provisional:boolean,archived:boolean)=>{
  const prior=byId.get(row.id);
  if(!prior||row.revision>prior.row.revision||row.revision===prior.row.revision&&archived&&!prior.archived)
   byId.set(row.id,{row,provisional,archived});
 };

 for(const receipt of context.archive){
  const snapshot=receipt.snapshot;
  const ownHistorical=role==='team_leader'&&receipt.leaderMembershipId===membershipId&&sites.has(receipt.worksiteId)&&(!agencyId||agencyId===receipt.agencyId);
  if(!ownHistorical&&!canView(receipt.worksiteId,receipt.agencyId)||snapshot.factoryId!==organizationId||
   snapshot.source!=='connected-factory'||snapshot.status!=='received'||snapshot.organizationId!==receipt.agencyId||
   snapshot.worksiteId!==receipt.worksiteId||snapshot.dateFrom!==receipt.dateFrom||
   snapshot.dateTo!==receipt.dateTo||snapshot.dateFrom>bounds.to||snapshot.dateTo<bounds.from)continue;
  for(const row of snapshot.rows){
   const day=row.data.localDate;
   if(day<snapshot.dateFrom||day>snapshot.dateTo||!matches(day,row.membershipId))continue;
   remember({...row,workerLabel:row.workerLabel??getLabel(row.membershipId),
    worksiteId:receipt.worksiteId,worksiteName:snapshot.worksiteName,factoryReview:'checked'},false,true);
  }
 }

 for(const shift of context.shifts){
  if(!canView(shift.worksite_id,shift.agency_id)||!matches(shift.data.localDate,shift.membership_id))continue;
  const provisional=shift.tentative===true||shift.data.nfcPresence==='pending';
  remember({id:shift.id,membershipId:shift.membership_id,revision:shift.revision,data:shift.data,
   workerLabel:getLabel(shift.membership_id),worksiteId:shift.worksite_id,worksiteName:sites.get(shift.worksite_id),
   presencePending:shift.data.nfcPresence==='pending',factoryReview:provisional?'pending':shift.sent?'checked':shift.state==='ready'?'checked-unsent':'pending'},provisional,false);
 }

 const entries=[...byId.values()];
 const rows=entries.filter(entry=>!entry.provisional).map(entry=>entry.row).sort(timecardRowOrder);
 const provisionalRows=entries.filter(entry=>entry.provisional).map(entry=>entry.row).sort(timecardRowOrder);
 if(!rows.length&&!provisionalRows.length)return;
 const {paidMinutes,grossMinutes}=timecardTotals(rows);
 return {source:'factory-monthly',status:'preview',organizationId,worksiteId:siteId??'',worksiteName:title,
  dateFrom:bounds.from,dateTo:bounds.to,timeZone:'Europe/Warsaw',paidMinutes,grossMinutes,rows,provisionalRows,
  checkedCount:rows.filter(isFactoryRowChecked).length};
}
