import {isWorkerLocal} from './worker-enrollment';
import type {ShiftData} from './timecards';

export type OwnRole='factory_admin'|'team_leader'|'worker';
export type OwnWorker={id:string;name:string;worksiteIds:string[]};
export type OwnShift={organizationId:string;id:string;worksiteId:string;membershipId:string;revision:number;source:'manual'|'nfc';status:'pending'|'approved'|'cancelled';data:ShiftData};
export type OwnPreview={organizationId:string;month:string;workerIds:string[];rows:OwnShift[];paidMinutes:number;grossMinutes:number;pendingCount:number;digest:string};
export type OwnSheet=OwnPreview&{id:string;createdAt:string;state:'saved'};
export type OwnDelivery=OwnPreview&{id:string;worksiteId:string;leaderId:string;createdAt:string;state:'pending'|'approved'|'returned';revision:number;reason:string|null;senderName?:string};
export type OwnPayslip={organizationId:string;id:string;month:string;workerId:string;sheetId:string;rateCents:number;rateOverrides?:{from:string;to:string;rateCents:number;paidMinutes:number}[];deductions:{name:string;cents:number}[];paidMinutes:number;grossCents:number;netCents:number;deductionCents:number;revision:number;state:'draft'|'issued';issuedAt:string|null};
export type OwnHistoryKind='timesheets'|'payslips'|'deliveries';
export type OwnPage={organizationId:string;kind:OwnHistoryKind;items:{id:string;month:string;createdAt:string;workerIds?:string[];workerId?:string;paidMinutes:number}[];next:{createdAt:string;id:string}|null};
export type OwnContext={organizationId:string;membershipId:string;role:OwnRole;month:string;ownStaffEnabled:true;staffShiftCancel?:boolean;factoryOwnNfc?:boolean;datedRatesEnabled?:boolean;sites:{id:string;name:string;nfc?:boolean}[];workers:OwnWorker[];shifts:OwnShift[];drafts:OwnPayslip[];deliveries:Pick<OwnDelivery,'id'|'worksiteId'|'leaderId'|'month'|'createdAt'|'state'|'revision'|'reason'>[]};
const id=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
export const ownMonth=(x:unknown):x is string=>typeof x==='string'&&/^20\d\d-(0[1-9]|1[0-2])$/.test(x);
const jsDate=(x:string)=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const int=(x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const clock=(x:unknown)=>typeof x==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x);
const minutesOf=(x:OwnShift)=>int(x?.data?.paidMinutes)&&int(x.data.grossMinutes)&&int(x.data.breakMinutes)&&x.data.paidMinutes<=x.data.grossMinutes;
function shift(x:OwnShift,month:string,org:string){
 return x&&x.organizationId===org&&id(x.id)&&id(x.worksiteId)&&id(x.membershipId)&&int(x.revision)&&x.revision>=1&&['manual','nfc'].includes(x.source)&&['approved','cancelled','pending'].includes(x.status)&&minutesOf(x)&&
  typeof x.data.localDate==='string'&&x.data.localDate.slice(0,7)===month&&clock(x.data.startTime)&&clock(x.data.endTime);
}
export function parseOwnPreview(value:unknown,org:string,month:string){
 const v=value as OwnPreview;
 if(v?.organizationId!==org||v.month!==month||!Array.isArray(v.workerIds)||!v.workerIds.every(id)||new Set(v.workerIds).size!==v.workerIds.length||
  !Array.isArray(v.rows)||!v.rows.every(row=>shift(row,month,org)&&v.workerIds.includes(row.membershipId))||
  !int(v.paidMinutes)||!int(v.grossMinutes)||!int(v.pendingCount)||v.paidMinutes>v.grossMinutes||typeof v.digest!=='string'||!v.digest)return;
 return v;
}
export function parseOwnSheet(value:unknown,org:string,month:string){
 const v=value as OwnSheet;
 return parseOwnPreview(v,org,month)&&id(v.id)&&jsDate(v.createdAt)&&v.state==='saved'?v:undefined;
}
export function parseOwnDelivery(value:unknown,org:string,month:string){
 const v=value as OwnDelivery;
 return parseOwnPreview(v,org,month)&&id(v.id)&&id(v.worksiteId)&&id(v.leaderId)&&v.rows.every(r=>r.worksiteId===v.worksiteId)&&
  jsDate(v.createdAt)&&['approved','pending','returned'].includes(v.state)&&int(v.revision)&&
  (v.reason===null||typeof v.reason==='string')?v:undefined;
}
export function parseOwnPayslip(value:unknown,org:string,month?:string,workerId?:string){
 const v=value as OwnPayslip;
 if(v?.organizationId!==org||!ownMonth(v.month)||month&&v.month!==month||!id(v.id)||!id(v.sheetId)||!id(v.workerId)||workerId&&v.workerId!==workerId||
  ![v.rateCents,v.paidMinutes,v.grossCents,v.deductionCents,v.netCents,v.revision].every(int)||
  (v.rateOverrides!==undefined&&(!Array.isArray(v.rateOverrides)||!v.rateOverrides.length||v.rateOverrides.length>31||v.rateOverrides.some((r,i,a)=>!r||typeof r.from!=='string'||typeof r.to!=='string'||!r.from.startsWith(v.month+'-')||!r.to.startsWith(v.month+'-')||r.from>r.to||i>0&&a[i-1].to>=r.from||!int(r.rateCents)||r.rateCents<1||r.rateCents>1000000||!int(r.paidMinutes))||v.rateOverrides.reduce((n,r)=>n+r.paidMinutes,0)>v.paidMinutes))||
  !Array.isArray(v.deductions)||v.deductions.some(x=>typeof x?.name!=='string'||!int(x.cents))||
  v.deductions.reduce((sum,d)=>sum+d.cents,0)!==v.deductionCents||v.grossCents-v.deductionCents!==v.netCents||
  (v.state==='issued'?!v.issuedAt||!jsDate(v.issuedAt):v.state!=='draft'||v.issuedAt!==null))return;
 return v;
}
export function parseOwnContext(value:unknown,org:string,member:string,role:OwnRole,month:string){
 const v=value as OwnContext;
 if(v?.ownStaffEnabled!==true||v.organizationId!==org||v.membershipId!==member||v.role!==role||v.month!==month||
  !Array.isArray(v.sites)||!v.sites.every(s=>id(s?.id)&&typeof s.name==='string'&&(s.nfc===undefined||typeof s.nfc==='boolean'))||
  !Array.isArray(v.workers)||!v.workers.every(w=>id(w?.id)&&typeof w.name==='string'&&Array.isArray(w.worksiteIds)&&w.worksiteIds.every(id))||
  role==='worker'&&v.workers.some(w=>w.id!==member)||
  !Array.isArray(v.shifts)||!v.shifts.every(s=>shift(s,month,org)&&(role!=='worker'||s.membershipId===member))||
  !Array.isArray(v.drafts)||role!=='factory_admin'&&v.drafts.length>0||v.drafts.some(d=>!parseOwnPayslip(d,org,month))||
  !Array.isArray(v.deliveries)||v.deliveries.length>10||v.deliveries.some(d=>!id(d.id)||!id(d.worksiteId)||d.month!==month||!['pending','approved','returned'].includes(d.state)))return;
 return v;
}
export function parseOwnPage(value:unknown,org:string,kind:OwnHistoryKind){
 const v=value as OwnPage;
 if(v?.organizationId!==org||v.kind!==kind||!Array.isArray(v.items)||v.items.length>10||
  v.items.some(x=>!id(x?.id)||!ownMonth(x.month)||!jsDate(x.createdAt)||!int(x.paidMinutes))||
  v.next!==null&&(!id(v.next?.id)||!jsDate(v.next.createdAt)||v.items.length!==10||v.items.at(-1)?.id!==v.next.id))return;
 return v;
}
export async function ownStaffRequest(org:string,action:string,body?:object,signal?:AbortSignal):Promise<unknown>{
 if(!id(org)||location.protocol!=='https:'&&!isWorkerLocal())throw Error('unavailable');
 const r=await fetch('/api/factory-timecards/'+org+'/own-staff-'+action,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,
  headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
 if(!r.ok||r.headers.get('content-type')?.split(';')[0]!=='application/json'){
  const payload=await r.json().catch(()=>({}));
  const known=['conflict','period-closed','not-enabled','missing-delivery','unavailable','denied','active-nfc','active-shift','unresolved','entry-mode'];
  throw Error(known.includes(payload?.error)?payload.error:r.status===403||r.status===401?'denied':r.status===409?'conflict':'unavailable');
 }
 return r.json();
}
