import {readWithRetry,retryableStatus,TemporaryReadError} from './retry-read.ts';
import {isWorkerLocal} from './worker-enrollment.ts';
import type {CalendarShift} from './worker-calendar-data.ts';
import type {WorkerReviewRequest} from './timecards.ts';

type WorkerShiftPageInput={month:string;page:number;includeInternal:boolean;includeFactory:boolean;focusDay?:string;focusShift?:string};
export type WorkerShiftPage={organizationId:string;membershipId:string;month:string;page:number;pageCount:number;total:number;
 shifts:CalendarShift[];totals:{recorded:number;confirmed:number;estimated:number};reviewRequests:WorkerReviewRequest[]};
const nonnegative=(v:unknown):v is number=>Number.isSafeInteger(v)&&(v as number)>=0;
export async function workerShiftPage(org:string,member:string,input:WorkerShiftPageInput,signal:AbortSignal){
 if(location.protocol!=='https:'&&!isWorkerLocal())throw Error('unavailable');
 return readWithRetry(async ctl=>{
  const r=await fetch('/api/factory-timecards/'+org+'/worker-shift-page',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
   signal:ctl,headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(input)});
  if(retryableStatus(r.status))throw new TemporaryReadError();
  if(!r.ok||r.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error('unavailable');
  const v=await r.json() as WorkerShiftPage;
  if(!v||v.organizationId!==org||v.membershipId!==member||v.month!==input.month||!nonnegative(v.total)||!Number.isSafeInteger(v.page)
   ||v.page<1||v.page>v.pageCount||v.pageCount!==Math.max(1,Math.ceil(v.total/10))||!Array.isArray(v.shifts)||v.shifts.length>10
   ||!Array.isArray(v.reviewRequests)||!v.totals||![v.totals.recorded,v.totals.confirmed,v.totals.estimated].every(nonnegative)
   ||v.shifts.some(s=>!s?.data?.localDate?.startsWith(input.month+'-')||!['internal','factory'].includes(s.source)))throw Error('unavailable');
  return v;
 },signal,1);
}
