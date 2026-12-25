import {timesheetSenderLabel,timesheetSenderName} from './timesheet-sender.ts';
import {retryableStatus,TemporaryReadError} from './retry-read.ts';
import {workerLabelText} from './member-label.ts';
import {isWorkerLocal} from './worker-enrollment.ts';import type {ShiftData,Snapshot,CalendarMonthTotals} from './timecards';
export type FactoryShift={id:string;worksite_id:string;agency_id:string;membership_id:string;revision:number;source:'self'|'attendance';state:'needs-review'|'needs-confirmation'|'disputed'|'ready';sent:boolean;data:ShiftData&{foremanRecorded?:boolean;nfcPresence?:'pending'|'confirmed'|'cancelled';nfcForemanProposal?:{data:ShiftData;reason:string;nfc:Pick<ShiftData,'startTime'|'endTime'>}};leaderCanCorrect?:boolean;leaderCanObserveNfc?:boolean;workerCanRequestReview?:boolean;reviewRequest?:string|null;workerCanCorrect?:boolean;workerCanCancel?:boolean;tentative?:boolean};
export type FactorySnapshot=Omit<Snapshot,'source'|'status'>&{source:'connected-factory';status:'received';factoryId:string;factoryName:string;agencyName:string;senderName?:string};
export type ReturnedFactoryReceipt={id:string;worksiteId:string;agencyId:string;dateFrom:string;dateTo:string;returnReason:string;returnedAt:string};
export type FactoryHoursContext={monthTotals?:CalendarMonthTotals;factoryAdminRead?:boolean;staffShiftCancel?:boolean;organizationId:string;membershipId:string;role:'worker'|'team_leader'|'agency_admin'|'factory_admin';scopeMonth?:string|null;archiveOmitted?:boolean;agencySiteSheetsEnabled?:boolean;returnedReceipts?:ReturnedFactoryReceipt[];sites:{id:string;name:string;factoryId:string;mode:'self'|'attendance'|null;modeRevision:number;nfcPresenceRequired?:boolean|null}[];agencies:{id:string;name:string;worksiteId:string}[];workers:{membershipId:string;agencyId:string}[];assignments:{worksiteId:string;membershipId:string;agencyId:string;agencyName:string;validFrom?:string|null;validUntil?:string|null;nfc?:boolean;leaderId?:string|null}[];placements:{id:string;worksiteId:string;membershipId:string;agencyId:string;startsAt:string;state:string}[];shifts:FactoryShift[];cancelledPresence?:FactoryShift[];liveAgencyShifts?:FactoryShift[];archive:{reconcileRows?:string[];id:string;worksiteId:string;agencyId:string;dateFrom:string;dateTo:string;leaderMembershipId?:string|null;agencyApproval?:'pending'|'approved'|'returned'|null;returnReason?:string;returnedAt?:string;snapshot:FactorySnapshot}[]};
export function availableFactoryPlacementWorkers(context:Pick<FactoryHoursContext,'workers'|'placements'|'assignments'>,agencyId:string,worksiteId:string,now=Date.now()){
 if(!worksiteId)return [];
 const occupied=new Set(context.placements.filter(p=>p.agencyId===agencyId&&p.worksiteId===worksiteId&&(p.state==='pending'||p.state==='approved')).map(p=>p.membershipId));
 for(const a of context.assignments){
  if(a.agencyId===agencyId&&a.worksiteId===worksiteId&&(!a.validUntil||Date.parse(a.validUntil)>now))occupied.add(a.membershipId);
 }
 return context.workers.filter(w=>w.agencyId===agencyId&&!occupied.has(w.membershipId));
}
export type FactoryContextWindow={month:string;archive?:never;workerMonth?:never;workerNotices?:never;foremanNotices?:never}|{archive:'none';month?:never;workerMonth?:never;workerNotices?:never;foremanNotices?:never}|{workerMonth:string;month?:never;archive?:never;workerNotices?:never;foremanNotices?:never}|{workerNotices:true;month?:never;workerMonth?:never;archive?:never;foremanNotices?:never}|{foremanNotices:true;month?:never;workerMonth?:never;archive?:never;workerNotices?:never};
export async function factoryHoursCall(org:string,action:string,body?:unknown,signal?:AbortSignal,window?:FactoryContextWindow):Promise<unknown>{
 if(location.protocol!=='https:'&&!isWorkerLocal())throw Error('unavailable');
 if(window&&(action!=='context'||body!==undefined||(window.month??window.workerMonth)!==undefined&&!/^20\d\d-(0[1-9]|1[0-2])$/.test((window.month??window.workerMonth)!)))throw Error('invalid');
 const path='/api/factory-timecards/'+org+'/'+action+(window?(window.month?'?month='+encodeURIComponent(window.month):window.workerMonth?'?workerMonth='+encodeURIComponent(window.workerMonth):window.workerNotices?'?workerNotices=1':window.foremanNotices?'?foremanNotices=1':'?archive=none'):'');
 const r=await fetch(path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,headers:body===undefined?{Accept:'application/json'}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 const contextRead=action==='context'&&body===undefined;
 if(contextRead&&retryableStatus(r.status))throw new TemporaryReadError(r.status);
 if(!r.ok){const v=await r.json().catch(()=>({}));throw Error(r.status===401?'login':r.status===403?(v.error==='outside-assignment-period'?'outside-assignment-period':'denied'):['invalid','conflict','period-closed','unresolved','assignment-required','outside-assignment-period','entry-mode','active-shift','choose-source'].includes(v.error)?v.error:'uncertain')}
 if(r.headers.get('content-type')?.split(';')[0]!=='application/json'){if(contextRead)throw new TemporaryReadError(undefined,'invalid-response');throw Error('unavailable')}return r.json();
}
const uuid=(x:unknown)=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
export function parseFactorySnapshot(v:unknown):FactorySnapshot{
 const s=v as FactorySnapshot;if(!s||s.source!=='connected-factory'||s.status!=='received'||s.version!==1||s.timeZone!=='Europe/Warsaw'||!uuid(s.organizationId)||!uuid(s.factoryId)||!uuid(s.worksiteId)||!Array.isArray(s.rows)||!s.rows.length||s.rows.some(r=>!uuid(r.id)||!uuid(r.membershipId)||!r.data||!Number.isInteger(r.data.paidMinutes)||r.data.paidMinutes<=0||(r as unknown as {state:string}).state!=='ready')||s.rows.reduce((n,r)=>n+r.data.paidMinutes,0)!==s.paidMinutes)throw Error('unavailable');return s;
}
export function parseFactoryHours(v:unknown,org:string):FactoryHoursContext{
 const c=v as FactoryHoursContext;if(!c||c.organizationId!==org||!uuid(c.membershipId)||!['worker','team_leader','agency_admin','factory_admin'].includes(c.role))throw Error('unavailable');
 for(const k of ['sites','agencies','workers','assignments','placements','shifts','archive'] as const)if(!Array.isArray(c[k]))throw Error('unavailable');
 for(const s of c.sites)if(!uuid(s.id)||!uuid(s.factoryId)||typeof s.name!=='string'||![null,'self','attendance'].includes(s.mode)||!Number.isInteger(s.modeRevision))throw Error('unavailable');
 if(c.returnedReceipts!==undefined){
  if(!Array.isArray(c.returnedReceipts)||c.returnedReceipts.length>10||c.role!=='team_leader'&&c.returnedReceipts.length)throw Error('unavailable');
  const seen=new Set<string>(),day=(value:string)=>/^20\d\d-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
  for(const item of c.returnedReceipts){
   if(!item||!uuid(item.id)||!uuid(item.worksiteId)||!uuid(item.agencyId)||seen.has(item.id)||!day(item.dateFrom)||!day(item.dateTo)||item.dateFrom>item.dateTo||
    typeof item.returnReason!=='string'||item.returnReason.trim().length<1||item.returnReason.length>500||!Number.isFinite(Date.parse(item.returnedAt))||
    !c.sites.some(site=>site.id===item.worksiteId&&site.factoryId===org))throw Error('unavailable');
   seen.add(item.id);
  }
 }
 if(c.cancelledPresence!==undefined&&(!Array.isArray(c.cancelledPresence)||c.role!=='team_leader'&&c.cancelledPresence.length||c.cancelledPresence.some(s=>s?.data?.nfcPresence!=='cancelled'||!c.assignments.some(a=>a.worksiteId===s.worksite_id&&a.membershipId===s.membership_id&&a.agencyId===s.agency_id))))throw Error('unavailable');
 if(c.liveAgencyShifts!==undefined&&(!Array.isArray(c.liveAgencyShifts)||c.role!=='agency_admin'&&c.liveAgencyShifts.length))throw Error('unavailable');
 for(const s of [...c.shifts,...(c.liveAgencyShifts??[]),...(c.cancelledPresence??[])])if(!s||!uuid(s.id)||!uuid(s.membership_id)||!uuid(s.worksite_id)||!uuid(s.agency_id)||!['self','attendance'].includes(s.source)||!['needs-review','needs-confirmation','disputed','ready'].includes(s.state)||!Number.isInteger(s.revision)||s.reviewRequest!=null&&(typeof s.reviewRequest!=='string'||s.reviewRequest.length>500)||!s.data||!Number.isInteger(s.data.paidMinutes)||s.data.paidMinutes<=0)throw Error('unavailable');
 for(const a of c.archive){if(a.agencyApproval!=null&&(!['pending','approved','returned'].includes(a.agencyApproval)||c.role!=='agency_admin'&&!(c.role==='team_leader'&&a.agencyApproval==='returned'))||!uuid(a.id)||!uuid(a.worksiteId)||!uuid(a.agencyId)||a.leaderMembershipId!=null&&(c.role!=='team_leader'||a.leaderMembershipId!==c.membershipId))throw Error('unavailable');const s=parseFactorySnapshot(a.snapshot);
  if(a.reconcileRows!==undefined&&(!Array.isArray(a.reconcileRows)||new Set(a.reconcileRows).size!==a.reconcileRows.length||a.reconcileRows.some(id=>!uuid(id)||!s.rows.some(row=>row.id===id))||a.reconcileRows.length>0&&(c.role!=='agency_admin'||a.agencyApproval!=='pending')))throw Error('unavailable');
  if(s.worksiteId!==a.worksiteId||s.organizationId!==a.agencyId||s.dateFrom!==a.dateFrom||s.dateTo!==a.dateTo||c.role==='agency_admin'&&s.organizationId!==org)throw Error('unavailable')}

 if(c.role==='worker'&&(c.archive.length||c.shifts.some(s=>s.membership_id!==c.membershipId)||c.assignments.some(s=>s.membershipId!==c.membershipId)))throw Error('unavailable');
 if(c.role==='agency_admin'){
  const sites=new Set(c.sites.map(s=>s.id));
  if(c.shifts.length||c.liveAgencyShifts?.some(s=>s.agency_id!==org||s.sent!==false||!sites.has(s.worksite_id)))throw Error('unavailable');
 }
 if(c.role==='factory_admin'){
  if(c.factoryAdminRead!==true&&(c.shifts.length||c.archive.length))throw Error('unavailable');
  const sites=new Set(c.sites.filter(s=>s.factoryId===org).map(s=>s.id));
  if(c.assignments.some(a=>!a||!sites.has(a.worksiteId)||!uuid(a.membershipId)||!uuid(a.agencyId)||typeof a.agencyName!=='string'||a.leaderId!=null&&!uuid(a.leaderId)))throw Error('unavailable');
  if(c.shifts.some(s=>!sites.has(s.worksite_id))||c.archive.some(a=>!sites.has(a.worksiteId)||
   a.snapshot.factoryId!==org||a.snapshot.worksiteId!==a.worksiteId||a.snapshot.organizationId!==a.agencyId||
   a.snapshot.dateFrom!==a.dateFrom||a.snapshot.dateTo!==a.dateTo))throw Error('unavailable');
 }
 return c;
}
export function factorySnapshotCsv(s:FactorySnapshot,perspective:'sent'|'received'='received'){
 const cell=(v:unknown)=>{let x=String(v??'');if(/^[=+\-@\t\r\n]/.test(x))x="'"+x;return '"'+x.replaceAll('"','""')+'"'};
 const rows:unknown[][]=[['Timeax '+perspective+' factory timecard',s.factoryName,s.worksiteName,s.agencyName,s.dateFrom,s.dateTo,s.timeZone],['Shift ID','Worker / organization reference (archive snapshot)','Revision','Local date','Start','End','Start UTC','End UTC','Gross minutes','Break minutes','Paid minutes','Comment']];
 const sender=timesheetSenderName(s.senderName);if(sender)rows.splice(1,0,[timesheetSenderLabel('en'),sender]);
 for(const r of s.rows)rows.push([r.id,workerLabelText(r.workerLabel,'Name not recorded','No.'),r.revision,r.data.localDate,r.data.startTime,r.data.endTime,r.data.startAt,r.data.endAt,r.data.grossMinutes,r.data.breakMinutes,r.data.paidMinutes,r.data.comment]);
 rows.push(['Total paid minutes',s.paidMinutes]);return '\uFEFF'+rows.map(r=>r.map(cell).join(';')).join('\r\n')+'\r\n';
}
