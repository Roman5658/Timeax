const time=n=>Number.isSafeInteger(n)&&n>=0;
const same=(v,id)=>typeof id==='string'&&id.length>0&&v?.organizationId===id;

/**
 * An additional filter AFTER existing role/site ACL. Use verified server ledger and immutable
 * source-version timestamps, never request timestamps, selected plans or provider redirect status.
 * Scope must describe the recipient workspace even for records sent by another organization.
 */
export function createWorkspaceCommercialAccess({organizationId,ledger,now}){
 const noAccess={mode:'unavailable',mayWrite:false,mayReadVersion:()=>false};
 if(!same(ledger,organizationId)||ledger.confirmed!==true||!time(now)||!Array.isArray(ledger.periods))return noAccess;
 const periods=[];
 for(const p of ledger.periods){
  if(!same(p,organizationId)||!time(p.from)||!time(p.to)||p.from>=p.to)return noAccess;
  if(p.from<=now)periods.push({from:p.from,to:p.to});
 }
 periods.sort((a,b)=>a.from-b.from||a.to-b.to);
 const continuous=[];
 for(const interval of periods){
  const last=continuous.at(-1);
  if(last&&interval.from<=last.to)last.to=Math.max(last.to,interval.to);
  else continuous.push(interval);
 }
 const active=continuous.some(p=>p.from<=now&&now<p.to);
 return {
  mode:active?'active':continuous.length?'archive':'inactive',
  mayWrite:active,
  mayReadVersion(row){
   if(!same(row,organizationId)||row.billingWorkspaceId!==organizationId||typeof row.versionId!=='string'||!row.versionId||!time(row.workStartedAt)||
      !time(row.workEndedAt)||row.workStartedAt>=row.workEndedAt||!time(row.versionAvailableAt)||
      row.versionAvailableAt<row.workEndedAt||row.versionAvailableAt>now)return false;
   return continuous.some(p=>p.from<=row.workStartedAt&&row.workEndedAt<=p.to&&row.versionAvailableAt<p.to);
  }
 };
}
