import type {Snapshot,ShiftData,TimecardContext,TimecardShift} from './timecards.ts';
import type {AgencyBounds} from './agency-hours-scope.ts';
import type {WorkerLabel} from './member-label.ts';
import type {VisibleAbsence} from './live-timecard-absences.ts';
import type {FactoryShift,FactorySnapshot} from './factory-timecards.ts';
import {workerLabelText} from './member-label.ts';

export type AgencyTimecardSnapshot=Snapshot|FactorySnapshot;
type FactoryReview='checked'|'checked-unsent'|'pending'|'worker-confirmation'|'worker-correction'|'disputed';
type FactoryReviewLabels={checked:string;checkedUnsent:string;pending:string;workerConfirmation:string;workerCorrection:string;disputed:string;mixedReview:string};
export const isFactoryRowChecked=(row:Pick<ReportRow,'factoryReview'>)=>row.factoryReview==='checked'||row.factoryReview==='checked-unsent';
export function factoryShiftReview(shift:Pick<FactoryShift,'sent'|'state'|'tentative'|'revision'>,provisional=false):FactoryReview{
 if(shift.sent)return 'checked';
 if(provisional||shift.tentative===true)return 'pending';
 if(shift.state==='ready')return 'checked-unsent';
 if(shift.state==='needs-confirmation')return shift.revision>1?'worker-correction':'worker-confirmation';
 return shift.state==='disputed'?'disputed':'pending';
}
export function factoryReviewLabel(rows:readonly Pick<ReportRow,'factoryReview'>[],labels:FactoryReviewLabels){
 if(!rows.length)return labels.pending;
 const open=new Set(rows.filter(row=>!isFactoryRowChecked(row)).map(row=>row.factoryReview??'pending'));
 if(open.size>1)return labels.mixedReview;
 if(open.has('worker-correction'))return labels.workerCorrection;
 if(open.has('worker-confirmation'))return labels.workerConfirmation;
 if(open.has('disputed'))return labels.disputed;
 if(open.size)return labels.pending;
 return rows.some(row=>row.factoryReview==='checked-unsent')?labels.checkedUnsent:labels.checked;
}
export type ReportRow=Snapshot['rows'][number]&{worksiteId?:string;worksiteName?:string;liveState?:TimecardShift['state'];presencePending?:boolean;factoryReview?:FactoryReview};
export type LiveTimekeepingReport={
 source:'internal-live';status:'preview';organizationId:string;worksiteId:string;worksiteName:string;
 dateFrom:string;dateTo:string;timeZone:'Europe/Warsaw';paidMinutes:number;grossMinutes:number;rows:ReportRow[];
 absences?:Array<VisibleAbsence&{name:string}>;
 exportRoster?:ReadonlyArray<{id:string;name:string}>;
};
export type FactoryMonthlyReport=Omit<LiveTimekeepingReport,'source'>&{source:'factory-monthly';checkedCount:number;provisionalRows:readonly ReportRow[]};
export type OwnFactoryTimecardReport=Omit<LiveTimekeepingReport,'source'|'status'|'absences'|'exportRoster'>&{source:'factory-own';status:'preview'|'archived';absences?:never;exportRoster?:never};
export type TimecardReport=AgencyTimecardSnapshot|LiveTimekeepingReport|FactoryMonthlyReport|OwnFactoryTimecardReport;
type Row=ReportRow;

export function liveTimekeepingReport(scope:TimecardContext,matching:ReadonlyArray<{id:string;rows:TimecardShift[]}>,bounds:AgencyBounds|undefined,allSitesLabel:string,label:(id:string)=>WorkerLabel|undefined,absences?:LiveTimekeepingReport['absences']):LiveTimekeepingReport|undefined{
 if(scope.role!=='agency_admin'||bounds===undefined)return;
 const allowed=new Set(scope.shifts),seen=new Set<string>(),rows:ReportRow[]=[];
 for(const entry of matching)for(const row of entry.rows){
  if(row.membershipId!==entry.id||!allowed.has(row)||seen.has(row.id))continue;
  seen.add(row.id);
  rows.push({id:row.id,membershipId:row.membershipId,revision:row.revision,data:row.data,
   worksiteId:row.worksiteId,worksiteName:row.worksiteName,liveState:row.state,workerLabel:label(row.membershipId)});
 }
 if(!rows.length&&!absences?.length)return;
 rows.sort(timecardRowOrder);
 const unique=new Map([...rows.map(row=>[row.worksiteId!,row.worksiteName!] as const),...(absences??[]).map(row=>[row.worksiteId,row.worksiteName] as const)]);
 const dates=[...rows.map(row=>row.data.localDate),...(absences??[]).flatMap(row=>[row.dateFrom,row.dateTo])].sort();
 const [[worksiteId,worksiteName]]=[...unique];
 const {paidMinutes,grossMinutes}=timecardTotals(rows);
 return {source:'internal-live',status:'preview',organizationId:scope.organizationId,worksiteId:unique.size===1?worksiteId:'',worksiteName:unique.size===1?worksiteName:allSitesLabel,
  dateFrom:bounds?.from??dates[0],dateTo:bounds?.to??dates[dates.length-1],timeZone:scope.timeZone,paidMinutes,grossMinutes,rows,absences};
}
export type TimecardTotals={shiftCount:number;grossMinutes:number;breakMinutes:number;paidMinutes:number};
export const timecardRowOrder=(a:Row,b:Row)=>a.data.localDate.localeCompare(b.data.localDate)||a.data.startTime.localeCompare(b.data.startTime)||a.id.localeCompare(b.id);
export function timecardTotals(rows:readonly {data:ShiftData}[]):TimecardTotals{
 return rows.reduce((x,{data})=>({shiftCount:x.shiftCount+1,grossMinutes:x.grossMinutes+data.grossMinutes,
  breakMinutes:x.breakMinutes+(Number.isSafeInteger(data.breakMinutes)&&data.breakMinutes>=0?data.breakMinutes:0),paidMinutes:x.paidMinutes+data.paidMinutes}),
 {shiftCount:0,grossMinutes:0,breakMinutes:0,paidMinutes:0});
}
export function snapshotExportRows(snapshot:TimecardReport,membershipId?:string){
 const rows=membershipId?snapshot.rows.filter(r=>r.membershipId===membershipId):snapshot.rows;
 if(snapshot.source==='factory-monthly'&&!rows.length)throw Error('No finished shifts to export');
 if(membershipId&&!rows.length&&!(snapshot.source==='internal-live'&&snapshot.absences?.some(a=>a.membershipId===membershipId)))throw Error('Worker does not match the report scope');
 return {rows,paidMinutes:membershipId?timecardTotals(rows).paidMinutes:snapshot.paidMinutes};
}
export function timecardWorkerGroups(rows:readonly Row[],missing:string,reference:string,locale:string){
 const data=new Map<string,Row[]>();
 for(const row of rows){const prior=data.get(row.membershipId);if(prior)prior.push(row);else data.set(row.membershipId,[row]);}
 const groups=[...data].map(([id,values])=>{
  values.sort(timecardRowOrder);
  const label=[...values].reverse().find(r=>r.workerLabel?.name)?.workerLabel??values.find(r=>r.workerLabel?.reference)?.workerLabel;
  return {id,name:workerLabelText(label,missing,reference),rows:values,totals:timecardTotals(values)};
 });
 return groups.sort((a,b)=>a.name.localeCompare(b.name,locale)||a.id.localeCompare(b.id));
}
export function timecardBreakLabel(data:ShiftData,labels:{breakUnreported:string;breakNotTaken:string;breakPaid:string;breakUnpaid:string}){
 return data.breakStatus==='not-reported'?labels.breakUnreported:data.breakStatus==='not-taken'?labels.breakNotTaken:
  data.breakTreatment==='paid'?labels.breakPaid:labels.breakUnpaid;
}
