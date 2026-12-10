type AgencyHours={id:string;agencyId:string;agencyName:string;minutes:number};
const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s);
export async function readLeaderAgencyHours(org:string,member:string,site:string,leader:string,month:string,signal:AbortSignal){
 const q=new URLSearchParams({month,teamAt:site,leader});
 const r=await fetch('/api/factory-timecards/'+org+'/context?'+q,{credentials:'same-origin',cache:'no-store',redirect:'error',signal,headers:{Accept:'application/json'}});
 if(!r.ok||r.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error('unavailable');
 const v=await r.json() as {organizationId:string;membershipId:string;siteId:string;leaderId:string;month:string;workers:AgencyHours[]};
 if(v?.organizationId!==org||v.membershipId!==member||v.siteId!==site||v.leaderId!==leader||v.month!==month||!Array.isArray(v.workers)||
   v.workers.some(w=>!uuid(w?.id)||!uuid(w.agencyId)||w.agencyId===org||typeof w.agencyName!=='string'||!w.agencyName.trim()||!Number.isSafeInteger(w.minutes)||w.minutes<0))throw Error('unavailable');
 return v.workers;
}
export type {AgencyHours};
