import {retryableStatus,TemporaryReadError} from './retry-read.ts';
import type {WorkerLabel} from './member-label.ts';
import {workerLabelText} from './member-label.ts';
import {isWorkerLocal} from './worker-enrollment.ts';
export type ShiftData={entryTiming?:'backdated'|'advance';nfcTaps?:{startAt:string;endAt:string};nfcOffline?:{startAt:string;endAt:string;startSource:'online'|'offline';startReceivedAt?:string;endReceivedAt?:string;automatic?:boolean;confirmedByReviewer?:boolean};nfcPlanProposal?:{startAt:string;endAt:string|null};localDate:string;startTime:string;endTime:string;startAt:string;endAt:string;grossMinutes:number;paidMinutes:number;breakMinutes:number;breakStatus:'taken'|'not-taken'|'not-reported';breakTreatment:'paid'|'unpaid';comment:string;timeZone:'Europe/Warsaw'};
export type TimecardShift={id:string;worksiteId:string;worksiteName:string;membershipId:string;revision:number;state:'recorded'|'archived';workerCanCancel?:boolean;data:ShiftData};
export type WorkerReviewRequest={id:string;targetShiftId?:string|null;day:string;startTime:string;endTime:string;submittedAt:string;site:string;state:'pending'|'rejected';workerResponse?:'waiting'|'disputed'|null;proposalRevision?:number;proposal?:ShiftData|null;reviewComment?:string|null;disputeComment?:string|null};
export type CalendarMonthTotals={recorded:number;pending:number;disputed:number;shifts:number};
export type TimecardContext={monthTotals?:CalendarMonthTotals;scopeMonth?:string|null;organizationId:string;role:'worker'|'agency_admin';membershipId:string;timeZone:'Europe/Warsaw';worksites:{id:string;name:string;manualEntry?:boolean}[];shifts:TimecardShift[];reviewRequests?:WorkerReviewRequest[];workerShiftEdit?:boolean;staffShiftCancel?:boolean;archivePageEnabled?:boolean;issuedArchiveAmountsEnabled?:boolean;archiveSites?:{id:string;name:string}[];archive:{id:string;worksiteId:string;worksiteName:string;dateFrom:string;dateTo:string;paidMinutes:number;createdAt:string}[]};
export type Snapshot={version:1;source:'internal-agency';status:'archived';organizationId:string;worksiteId:string;worksiteName:string;dateFrom:string;dateTo:string;timeZone:'Europe/Warsaw';paidMinutes:number;grossMinutes:number;rows:{id:string;membershipId:string;revision:number;data:ShiftData;workerLabel?:WorkerLabel}[]};
export async function timecardCall(org:string,action:string,body?:unknown,signal?:AbortSignal,month?:string):Promise<unknown>{
 if(location.protocol!=='https:'&&!isWorkerLocal())throw Error('unavailable');
 if(month!==undefined&&(body!==undefined||action!=='context-live'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)))throw Error('invalid');
 const r=await fetch('/api/timecards/'+org+'/'+action+(month?'?month='+encodeURIComponent(month):''),{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,headers:body===undefined?{Accept:'application/json'}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 const contextRead=body===undefined&&['context','context-live'].includes(action)||action==='archive-list';
 if(contextRead&&retryableStatus(r.status))throw new TemporaryReadError(r.status);
 if(!r.ok){const v=await r.json().catch(()=>({}));throw Error(r.status===401?'login':r.status===403?'denied':r.status===409&&action==='create'&&v.error==='outside-assignment-period'?v.error:['invalid','conflict','period-closed','unresolved','assignment-required'].includes(v.error)?v.error:'uncertain')}
 if(r.headers.get('content-type')?.split(';')[0]!=='application/json'){if(contextRead)throw new TemporaryReadError(undefined,'invalid-response');throw Error('unavailable')}return r.json();
}
const id=(x:unknown)=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
const dataValid=(d:ShiftData)=>d&&d.timeZone==='Europe/Warsaw'&&typeof d.localDate==='string'&&typeof d.startTime==='string'&&typeof d.endTime==='string'&&typeof d.comment==='string'&&Number.isInteger(d.paidMinutes)&&d.paidMinutes>0&&Number.isInteger(d.grossMinutes)&&d.grossMinutes>=d.paidMinutes;
export function parseTimecards(v:unknown,org:string):TimecardContext{
 const c=v as TimecardContext;
 if(!c||c.organizationId!==org||!id(c.membershipId)||!['worker','agency_admin'].includes(c.role)||c.timeZone!=='Europe/Warsaw'||!Array.isArray(c.worksites)||!Array.isArray(c.shifts)||!Array.isArray(c.archive))throw Error('unavailable');
 for(const w of c.worksites)if(!id(w.id)||typeof w.name!=='string'||w.manualEntry!==undefined&&typeof w.manualEntry!=='boolean')throw Error('unavailable');
 for(const s of c.shifts)if(!id(s.id)||!id(s.membershipId)||!id(s.worksiteId)||!Number.isInteger(s.revision)||!['recorded','archived'].includes(s.state)||s.workerCanCancel!==undefined&&typeof s.workerCanCancel!=='boolean'||!dataValid(s.data))throw Error('unavailable');
 if(c.archiveSites!==undefined&&(!Array.isArray(c.archiveSites)||c.archiveSites.some(s=>!id(s?.id)||typeof s.name!=='string')||c.role==='worker'&&c.archiveSites.length))throw Error('unavailable');
 for(const a of c.archive)if(!id(a.id)||typeof a.dateFrom!=='string'||typeof a.dateTo!=='string')throw Error('unavailable');
 if(c.role==='worker'&&(c.archive.length||c.shifts.some(s=>s.membershipId!==c.membershipId)))throw Error('unavailable');
 if(c.reviewRequests!==undefined&&(!Array.isArray(c.reviewRequests)||c.reviewRequests.length>150||c.role!=='worker'&&c.reviewRequests.length>0||c.reviewRequests.some(r=>!id(r.id)||r.targetShiftId!=null&&!id(r.targetShiftId)||!/^\d{4}-\d\d-\d\d$/.test(r.day)||!/^\d\d:\d\d$/.test(r.startTime)||!/^\d\d:\d\d$/.test(r.endTime)||!['pending','rejected'].includes(r.state)||r.proposal!=null&&(!dataValid(r.proposal)||!Number.isSafeInteger(r.proposalRevision)||typeof r.reviewComment!=='string'))))throw Error('unavailable');
 return c;
}
export function parseSnapshot(v:unknown,org:string):Snapshot{
 const s=(v as {snapshot:Snapshot})?.snapshot;
 if(!s||s.version!==1||s.organizationId!==org||s.source!=='internal-agency'||s.status!=='archived'||s.timeZone!=='Europe/Warsaw'||!Number.isInteger(s.paidMinutes)||s.paidMinutes<1||!Number.isInteger(s.grossMinutes)||s.grossMinutes<s.paidMinutes||!Array.isArray(s.rows)||typeof s.worksiteName!=='string'||!s.rows.every(r=>id(r.id)&&id(r.membershipId)&&dataValid(r.data)))throw Error('unavailable');
 return s;
}
export function parseExactInternalSnapshot(v:unknown,org:string,documentId:string):Snapshot{
 if(!id(documentId)||(v as {id?:unknown})?.id!==documentId)throw Error('unavailable');
 return parseSnapshot(v,org);
}
export const minutesLabel=(n:number)=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
export function snapshotCsv(s:Snapshot){
 const cell=(value:unknown)=>{let t=String(value??'');if(/^[=+\-@\t\r\n]/.test(t))t="'"+t;return '"'+t.replaceAll('"','""')+'"'};
 const rows:unknown[][]=[['Timeax internal agency timecard',s.worksiteName,s.dateFrom,s.dateTo,s.timeZone],['Shift ID','Worker / organization reference (archive snapshot)','Revision','Local start date','Local start','Local end','Start UTC','End UTC','Gross minutes','Break minutes','Break treatment','Paid minutes','Comment']];
 for(const r of s.rows){const d=r.data;rows.push([r.id,workerLabelText(r.workerLabel,'Name not recorded','No.'),r.revision,d.localDate,d.startTime,d.endTime,d.startAt,d.endAt,d.grossMinutes,d.breakMinutes,d.breakTreatment,d.paidMinutes,d.comment])}
 rows.push(['Total paid minutes',s.paidMinutes]);return '\uFEFF'+rows.map(r=>r.map(cell).join(';')).join('\r\n')+'\r\n';
}
