import type {FactoryHoursContext} from './factory-timecards.ts';
import {factoryShiftReview,isFactoryRowChecked,timecardRowOrder,timecardTotals,type FactoryMonthlyReport,type ReportRow} from './timecard-document.ts';
import type {WorkerLabel} from './member-label.ts';

export function factoryMonthBounds(month:string){
 if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(month))return;
 const [year,index]=month.split('-').map(Number);
 return {from:month+'-01',to:new Date(Date.UTC(year,index,0)).toISOString().slice(0,10)};
}

/** Read-only view for one agency, not a payroll snapshot. Only an immutable
 * received revision is filed; live ready shifts are checked but not filed. */
export function factoryMonthlyReport(context:FactoryHoursContext,organizationId:string,month:string,title:string,label:(id:string)=>WorkerLabel|undefined):FactoryMonthlyReport|undefined{
 const bounds=factoryMonthBounds(month);
 if(!bounds||context.role!=='agency_admin'||context.organizationId!==organizationId)return;
 const inMonth=(day:string)=>day>=bounds.from&&day<=bounds.to;
 const byId=new Map<string,{row:ReportRow;provisional:boolean}>();
 const remember=(row:ReportRow,provisional=false)=>{
  const prior=byId.get(row.id);
  if(!prior||row.revision>prior.row.revision||
     row.revision===prior.row.revision&&row.factoryReview==='checked'&&prior.row.factoryReview!=='checked')
   byId.set(row.id,{row,provisional});
 };
 for(const a of context.archive){
  const s=a.snapshot;
  if(a.agencyApproval==='returned'||a.agencyId!==organizationId||s.organizationId!==organizationId||s.worksiteId!==a.worksiteId||
     s.dateFrom!==a.dateFrom||s.dateTo!==a.dateTo)continue;
  for(const row of s.rows)if(inMonth(row.data.localDate)&&row.data.localDate>=s.dateFrom&&row.data.localDate<=s.dateTo)
   remember({...row,workerLabel:row.workerLabel??label(row.membershipId),worksiteId:s.worksiteId,worksiteName:s.worksiteName,factoryReview:'checked'});
 }
 const sites=new Map(context.sites.map(s=>[s.id,s.name]));
 for(const row of context.liveAgencyShifts??[]){
  const worksiteName=sites.get(row.worksite_id);
  if(row.agency_id!==organizationId||row.sent||worksiteName===undefined||!inMonth(row.data.localDate))continue;
  remember({id:row.id,membershipId:row.membership_id,revision:row.revision,data:row.data,workerLabel:label(row.membership_id),
   worksiteId:row.worksite_id,worksiteName,presencePending:row.data.nfcPresence==='pending',factoryReview:factoryShiftReview(row)},row.tentative===true);
 }
 const entries=[...byId.values()];
 const rows=entries.filter(item=>!item.provisional).map(item=>item.row).sort(timecardRowOrder);
 const provisionalRows=entries.filter(item=>item.provisional).map(item=>item.row).sort(timecardRowOrder);
 if(!rows.length&&!provisionalRows.length)return;
 const {paidMinutes,grossMinutes}=timecardTotals(rows);
 return {source:'factory-monthly',status:'preview',organizationId,worksiteId:'',worksiteName:title,
  dateFrom:bounds.from,dateTo:bounds.to,timeZone:'Europe/Warsaw',paidMinutes,grossMinutes,rows,
  checkedCount:rows.filter(isFactoryRowChecked).length,provisionalRows};
}
