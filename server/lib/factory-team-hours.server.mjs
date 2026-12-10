const id=x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
export function parseFactoryTeamQuery(params){
 if(params.size!==3||!['month','teamAt','leader'].every(key=>params.getAll(key).length===1))return;
 const month=params.get('month'),siteId=params.get('teamAt'),leaderId=params.get('leader');
 if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(month??'')||!id(siteId)||!id(leaderId))return;
 return {month,siteId,leaderId};
}
export function projectFactoryTeamHours(result,organizationId,membershipId,{month,siteId,leaderId},now){
 if(result?.organizationId!==organizationId||result.role!=='factory_admin'||result.membershipId!==membershipId||
  result.factoryAdminRead!==true||result.scopeMonth!==month||!Array.isArray(result.sites)||!Array.isArray(result.assignments)||!Array.isArray(result.shifts))return;
 const workers=new Map(),seen=new Set();
 if(!result.sites.some(s=>s.id===siteId&&s.factoryId===organizationId))return;
 for(const a of result.assignments){
  if(a.worksiteId!==siteId||a.leaderId!==leaderId||!id(a.membershipId)||!id(a.agencyId)||a.agencyId===organizationId||
   typeof a.agencyName!=='string'||!a.agencyName.trim()||a.agencyName.length>250||
   a.validFrom!=null&&!(Date.parse(a.validFrom)<=now)||a.validUntil!=null&&!(Date.parse(a.validUntil)>now))continue;
  workers.set(a.agencyId+':'+a.membershipId,{id:a.membershipId,agencyId:a.agencyId,agencyName:a.agencyName,minutes:0});
 }
 for(const s of result.shifts){
  const key=s.agency_id+':'+s.membership_id,worker=workers.get(key),d=s.data;
  if(!worker||s.worksite_id!==siteId||s.tentative===true||d?.nfcPresence==='cancelled'||seen.has(s.id)||
   !d?.localDate?.startsWith(month+'-')||!(Date.parse(d.endAt)<=now)||!Number.isSafeInteger(d.paidMinutes)||d.paidMinutes<0)continue;
  seen.add(s.id);worker.minutes+=d.paidMinutes;
 }
 return {organizationId,membershipId,siteId,leaderId,month,workers:[...workers.values()]};
}
