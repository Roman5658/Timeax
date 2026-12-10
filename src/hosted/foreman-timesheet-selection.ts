import type {FactoryHoursContext,FactoryShift} from './factory-timecards.ts';

export type ForemanSendInput={worksiteId:string;agencyId:string;workerIds?:readonly string[];dateFrom:string;dateTo:string;confirmed:true;expectedDigest?:string};
export type ForemanSendScope=Omit<ForemanSendInput,'confirmed'|'expectedDigest'>;

export function selectForemanSendRows(context:FactoryHoursContext,scope:ForemanSendScope,now:number){
 const selected=scope.workerIds&&new Set(scope.workerIds);
 const rows=context.role==='team_leader'&&context.sites.some(s=>s.id===scope.worksiteId&&s.factoryId===context.organizationId)
  &&context.agencies.some(a=>a.worksiteId===scope.worksiteId&&a.id===scope.agencyId)
  ?context.shifts.filter(s=>s.worksite_id===scope.worksiteId&&s.agency_id===scope.agencyId&&!s.sent&&
    (!selected||selected.has(s.membership_id))&&s.data.localDate>=scope.dateFrom&&s.data.localDate<=scope.dateTo)
  :[];
 const pending=rows.filter(s=>s.state!=='ready'||s.tentative===true||s.data.nfcPresence==='pending'||!!s.data.nfcForemanProposal||!(s.data.foremanRecorded===true||Date.parse(s.data.endAt)<=now));
 const blocked=new Set(pending.map(s=>s.id));
 return {rows,pending,ready:rows.filter(s=>!blocked.has(s.id))};
}
export function foremanSendManifest(rows:readonly Pick<FactoryShift,'id'|'revision'>[]){
 return [...rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(row=>row.id+':'+row.revision).join(',');
}
export async function foremanSendDigest(rows:readonly Pick<FactoryShift,'id'|'revision'>[]){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(foremanSendManifest(rows)));
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
