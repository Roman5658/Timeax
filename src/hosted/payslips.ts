import {factoryDatedGross,factoryDatedRateSnapshot,matchesFactoryDatedSnapshot,type DatedGrossRate} from './factory-dated-payroll.ts';
import {factoryIssueErrors} from './payslip-issue-copy';
import type {WorkerLabel} from './member-label';
import {isWorkerLocal} from './worker-enrollment';import type {ShiftData} from './timecards';
export type RateLine={shiftId:string;date:string;minutes:number;rateId:string|null;basis:'gross'|'net'|null;cents:number|null;effectiveOn:string|null;scope:string};
export type PaySource={kind:'internal'|'factory';factoryMonthly?:boolean;receiptIds?:string[];sourceId:string;agencyId:string;siteId:string;dateFrom:string;dateTo:string;agencyName:string;siteName:string;workerKey:string;workerName:string;workerLabel?:WorkerLabel;paidMinutes:number;timeZone:'Europe/Warsaw';rows:{id:string;membershipId:string;revision:number;data:ShiftData}[]};
export type PayValues={mode:'saved-rates'|'gross-rate'|'gross-total'|'net-total'|'gross-periods';amountCents:number|null;knownNetCents:number|null;ratePeriods?:DatedGrossRate[];deductions:{name:string;cents:number}[];note:string};
export type PayCalculation=PayValues&{paidMinutes:number;grossCents:number;netCents:number;deductionCents:number;currency:'PLN';method:'actual-canonical-v1';rateSnapshot:RateLine[]};
export type PayDraft={id:string;agency_id:string;member_id:string;kind:'internal'|'factory';source_id:string;source:PaySource;source_sha256:string;rate_snapshot:RateLine[];assignee_id:string|null;calculation:PayCalculation|null;prior_monthly_calculation?:PayCalculation|null;revision:number};
export type PayPublication={id:string;sha256:string;issued_at:string;delivery:'cabinet';notification:'disabled';document:{id:string;version:1;source:PaySource;sourceSha256:string;calculation:PayCalculation;checkedAt:string;issuedAt:string;notice:string}};
export type IssuedPayrollSource={kind:PaySource['kind'];sourceId:string;workerKey:string};
export type PayContext={organizationId:string;membershipId:string;role:'agency_admin'|'accountant'|'worker';notification:'disabled';settings:{enabled:boolean;auto_draft:boolean;revision:number}|null;workers:{id:string}[];accountants:{id:string}[];groups:{id:string;name:string}[];rates:{id:string;group_id:string|null;member_id:string|null;effective_on:string;basis:string;cents:number}[];groupAssignments:{group_id:string;member_id:string;effective_on:string}[];sources:PaySource[];drafts:PayDraft[];published:PayPublication[];workerPublicationPage?:{next:string|null};factoryRatePeriodsEnabled?:boolean;staffPublicationArchive?:true;issuedSources?:IssuedPayrollSource[]};
export async function payslipsCall(org:string,action:string,body?:unknown,signal?:AbortSignal,accountantLink?:string):Promise<unknown>{
 if(location.protocol!=='https:'&&!isWorkerLocal())throw Error('unavailable');
 const r=await fetch((accountantLink?'/api/accountant-link/payslips/'+accountantLink+'/':'/api/payslips/')+org+'/'+action,{method:body===undefined?'GET':'POST',credentials:'same-origin',redirect:'error',cache:'no-store',signal,headers:body===undefined?{Accept:'application/json'}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 if(action==='issue'&&r.status===409&&r.headers.get('content-type')?.split(';')[0]==='application/json'){
  const code=(await r.json().catch(()=>null))?.error;
  if(factoryIssueErrors.includes(code))throw Error(code);
 }
 if(!r.ok)throw Error(r.status===401?'login':r.status===403?'denied':r.status===409?'conflict':r.status===400?'invalid':'unavailable');
 if(r.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error('unavailable');return r.json();
}
const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);
function validDatedCalculation(c:PayCalculation,s:PaySource){
 if(c.mode!=='gross-periods')return true;
 const expected=factoryDatedRateSnapshot(s,c.ratePeriods);
 return c.amountCents===null&&c.knownNetCents===null&&!!expected&&matchesFactoryDatedSnapshot(c.rateSnapshot,expected)&&
  c.paidMinutes===s.paidMinutes&&factoryDatedGross(c.paidMinutes,c.rateSnapshot,c.ratePeriods)===c.grossCents&&
  Number.isSafeInteger(c.netCents)&&c.netCents>=0&&c.grossCents-c.deductionCents===c.netCents&&Array.isArray(c.deductions)&&
  c.deductions.every(d=>Number.isSafeInteger(d?.cents)&&d.cents>=0)&&c.deductions.reduce((sum,d)=>sum+d.cents,0)===c.deductionCents;
}
export function parsePublication(v:unknown,org:string):PayPublication{const p=v as PayPublication,c=p?.document?.calculation,s=p?.document?.source;
 if(!p||!uuid(p.id)||p.document.id!==p.id||p.delivery!=='cabinet'||p.notification!=='disabled'||p.document.version!==1||!s||s.agencyId!==org||!uuid(s.workerKey)||!['internal','factory'].includes(s.kind)||!Array.isArray(s.rows)||!s.rows.length||s.rows.some(r=>r.membershipId!==s.workerKey)||!c||c.method!=='actual-canonical-v1'||c.currency!=='PLN'||!Number.isSafeInteger(c.netCents)||c.netCents<0||c.grossCents-c.deductionCents!==c.netCents||s.rows.reduce((n,r)=>n+r.data.paidMinutes,0)!==c.paidMinutes||s.paidMinutes!==c.paidMinutes||!Array.isArray(c.deductions)||c.deductions.reduce((n,d)=>n+d.cents,0)!==c.deductionCents||!validDatedCalculation(c,s))throw Error('unavailable');return p;
}
export function parsePayslips(v:unknown,org:string):PayContext{const c=v as PayContext;if(!c||c.organizationId!==org||!uuid(c.membershipId)||!['agency_admin','accountant','worker'].includes(c.role)||c.notification!=='disabled')throw Error('unavailable');
 for(const k of ['workers','accountants','groups','rates','groupAssignments','sources','drafts','published'] as const)if(!Array.isArray(c[k]))throw Error('unavailable');
 if(c.staffPublicationArchive!==undefined){
  if(c.staffPublicationArchive!==true||c.role==='worker'||c.published.length||!Array.isArray(c.issuedSources)||
    c.role==='accountant'&&c.issuedSources.length)throw Error('unavailable');
  const sourceKeys=new Set(c.sources.map(s=>s.kind+':'+s.sourceId+':'+s.workerKey));
  const supplied=c.issuedSources.map(s=>s&&['internal','factory'].includes(s.kind)&&uuid(s.sourceId)&&uuid(s.workerKey)?s.kind+':'+s.sourceId+':'+s.workerKey:'');
  if(new Set(supplied).size!==supplied.length||supplied.some(key=>!sourceKeys.has(key)))throw Error('unavailable');
 }
 for(const p of c.published){parsePublication(p,org);if(c.role==='worker'&&p.document.source.workerKey!==c.membershipId)throw Error('unavailable')}
 for(const d of c.drafts)if(d.agency_id!==org||d.source.agencyId!==org||d.member_id!==d.source.workerKey||!Array.isArray(d.rate_snapshot)||d.calculation?.mode==='gross-periods'&&!validDatedCalculation(d.calculation,d.source)||c.role==='accountant'&&d.assignee_id!==c.membershipId)throw Error('unavailable');
 if(c.role!=='agency_admin'&&(c.settings||c.sources.length||c.groups.length||c.rates.length||c.workers.length||c.accountants.length||c.groupAssignments.length))throw Error('unavailable');
 if(c.role==='worker'){
  const page=c.workerPublicationPage;
  if(c.drafts.length||c.published.length>10||!page||page.next!==null&&
    (typeof page.next!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z~[0-9a-f-]{36}$/.test(page.next)||c.published.length!==10))throw Error('unavailable');
 }return c;
}
export {payslipCents as cents,calculateDisplayedPay as payPreview} from './payroll-simple';
