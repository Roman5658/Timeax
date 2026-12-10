import type {FactoryHoursContext} from './factory-timecards';
import type {OwnContext} from './own-staff';
type Scope={factoryId:string;leaderId:string;siteId:string;month:string;now:number};
export function leaderOverviewRows(scope:Scope,agency:FactoryHoursContext|undefined,own:OwnContext|undefined,direct:readonly {workerId:string;leaderId:string;worksiteId:string}[],name:(id:string)=>string){
 const {factoryId,leaderId,siteId,month,now}=scope;
 const rows=new Map<string,{id:string;name:string;source:'own'|'agency';company:string;minutes:number}>();
 const seen=new Set<string>();
 const add=(key:string,shift:string,data:{localDate:string;endAt:string;paidMinutes:number})=>{
  const row=rows.get(key);
  if(!row||seen.has(key+':'+shift)||!data.localDate?.startsWith(month+'-')||!(Date.parse(data.endAt)<=now)||!Number.isSafeInteger(data.paidMinutes)||data.paidMinutes<0)return;
  seen.add(key+':'+shift);row.minutes+=data.paidMinutes;
 };
 if(agency?.organizationId===factoryId&&agency.scopeMonth===month){
  for(const a of agency.assignments){
   if(a.worksiteId!==siteId||a.leaderId!==leaderId||a.agencyId===factoryId||a.validFrom!=null&&!(Date.parse(a.validFrom)<=now)||a.validUntil!=null&&!(Date.parse(a.validUntil)>now))continue;
   rows.set(a.agencyId+':'+a.membershipId,{id:a.membershipId,name:name(a.membershipId),source:'agency',company:a.agencyName,minutes:0});
  }
  for(const s of agency.shifts)if(s.worksite_id===siteId&&!s.tentative&&s.data.nfcPresence!=='cancelled')add(s.agency_id+':'+s.membership_id,s.id,s.data);
 }
 if(own?.organizationId===factoryId&&own.month===month){
  const workers=new Map(own.workers.filter(w=>w.worksiteIds.includes(siteId)).map(w=>[w.id,w]));
  for(const a of direct){
   const worker=workers.get(a.workerId);
   if(a.leaderId===leaderId&&a.worksiteId===siteId&&worker)rows.set('own:'+worker.id,{id:worker.id,name:worker.name||name(worker.id),source:'own',company:'',minutes:0});
  }
  for(const s of own.shifts)if(s.worksiteId===siteId&&s.status!=='cancelled')add('own:'+s.membershipId,s.id,s.data);
 }
 return [...rows.values()];
}
