import {payslipsCall} from './payslips';
import {exactInternalMonthArchive,type IssuedArchiveAmounts} from './issued-archive-amounts';
import type {TimecardReport} from './timecard-document';
type AgencyOwner={organizationId:string;membershipId:string;role:string};
const uid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const cash=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=1_000_000_000;
type Read=AgencyOwner&{sourceId:string;kind:string;siteId:string;dateFrom:string;dateTo:string;amounts:{workerKey:string;grossCents:number;netCents:number}[]};
export async function readIssuedArchiveAmounts(snapshot:TimecardReport,sourceId:string|undefined,scope:AgencyOwner|undefined,signal:AbortSignal):Promise<IssuedArchiveAmounts|undefined>{
 if(signal.aborted||scope?.role!=='agency_admin'||scope.organizationId!==snapshot.organizationId||!uid.test(scope.membershipId)||!sourceId||!uid.test(sourceId)||
  !exactInternalMonthArchive(snapshot))return;
 try{
  const x=await payslipsCall(scope.organizationId,'issued-archive-amounts',{sourceId},AbortSignal.any([signal,AbortSignal.timeout(6000)])) as Read;
  if(signal.aborted||x?.organizationId!==scope.organizationId||x.membershipId!==scope.membershipId||x.role!==scope.role
   ||x.sourceId!==sourceId||x.kind!=='internal'||x.siteId!==snapshot.worksiteId||x.dateFrom!==snapshot.dateFrom||x.dateTo!==snapshot.dateTo
   ||!Array.isArray(x.amounts)||x.amounts.length>10000||snapshot.rows.length>10000)return;
  const roster=new Set(snapshot.rows.map(r=>r.membershipId));
  const amounts=new Map<string,{gross:number;net:number}>();
  for(const row of x.amounts){
   if(!row||!roster.has(row.workerKey)||!uid.test(row.workerKey)||amounts.has(row.workerKey)||!cash(row.grossCents)||!cash(row.netCents)||row.grossCents<row.netCents)return;
   amounts.set(row.workerKey,{gross:row.grossCents,net:row.netCents});
  }
  return {archive:snapshot,sourceId,amounts};
 }catch{ /* hours remain available even if issued amounts cannot be proven */ }
}
