import type {WorkerLabel} from './member-label';
import {parsePublication,payslipsCall,type PayContext,type PayPublication,type PaySource} from './payslips';

const id=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const day=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value));
const cursor=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z~[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
type StaffContext=Pick<PayContext,'organizationId'|'membershipId'|'role'>;
type PublicationSummary={id:string;workerKey:string;siteName:string;workerLabel:WorkerLabel|null;dateFrom:string;dateTo:string;paidMinutes:number;issuedAt:string;netCents:number};
export type StaffPublicationHistory={items:PublicationSummary[];next:string|null};
export type StaffPublicationPeriod={kind:PaySource['kind'];sourceId:string;siteId:string;dateFrom:string;dateTo:string;factoryMonthly?:boolean;exactSource:boolean};
function scopeMatches(value:{organizationId:string;membershipId:string;role:PayContext['role']}|undefined,context:StaffContext){
 return value?.organizationId===context.organizationId&&value.membershipId===context.membershipId&&value.role===context.role;
}
export async function loadStaffPublicationHistory(context:StaffContext,before:string|null,signal:AbortSignal,accountantLink?:string):Promise<StaffPublicationHistory>{
 if(context.role==='worker'||before!==null&&!cursor.test(before))throw Error('unavailable');
 const page=await payslipsCall(context.organizationId,'staff-publication-history',before===null?{}:{before},signal,accountantLink) as
   StaffPublicationHistory&StaffContext;
 if(!scopeMatches(page,context)||!Array.isArray(page.items)||page.items.length>10||new Set(page.items.map(v=>v?.id)).size!==page.items.length||
  page.items.some(v=>!v||!id(v.id)||!id(v.workerKey)||typeof v.siteName!=='string'||v.siteName.length>250||
    !day(v.dateFrom)||!day(v.dateTo)||v.dateFrom>v.dateTo||typeof v.issuedAt!=='string'||!Number.isFinite(Date.parse(v.issuedAt))||
    !Number.isSafeInteger(v.paidMinutes)||v.paidMinutes<=0||!Number.isSafeInteger(v.netCents)||v.netCents<0)||
  page.next!==null&&(typeof page.next!=='string'||!cursor.test(page.next)||page.next===before||page.items.length!==10||page.next.split('~')[1]!==page.items.at(-1)?.id))
  throw Error('unavailable');
 return {items:page.items,next:page.next};
}
export async function loadStaffPublicationPeriod(context:StaffContext,scope:StaffPublicationPeriod,signal:AbortSignal):Promise<PayPublication[]>{
 if(context.role!=='agency_admin'||!id(scope.sourceId))throw Error('unavailable');
 const value=await payslipsCall(context.organizationId,'staff-publication-period',{kind:scope.kind,sourceId:scope.sourceId,exactSource:scope.exactSource},signal) as StaffContext&{sourceId:string;kind:PaySource['kind'];documents:unknown[]};
 if(!scopeMatches(value,context)||value.sourceId!==scope.sourceId||value.kind!==scope.kind||!Array.isArray(value.documents))throw Error('unavailable');
 const rows=value.documents.map(row=>parsePublication(row,context.organizationId));
 if(new Set(rows.map(row=>row.id)).size!==rows.length||rows.some(({document:{source:s}})=>
  !day(s.dateFrom)||!day(s.dateTo)||s.dateFrom>s.dateTo||
  s.dateFrom>scope.dateTo||scope.dateFrom>s.dateTo||(scope.exactSource&&s.sourceId!==scope.sourceId)||
  (scope.factoryMonthly===true?s.kind!=='factory':s.siteId!==scope.siteId)))throw Error('unavailable');
 return rows;
}
