// Keep this literal read-only test in the server manifest; browser parity is
// asserted against needsForemanReview in performance-foreman-notices.test.mjs.
const needsForemanReview=row=>row.sent===false&&row.state==='needs-review'&&row.reviewRequestDeclined!==true&&!row.data?.nfcForemanProposal&&row.data?.nfcPresence!=='pending'&&(!row.data?.nfcTaps||typeof row.reviewRequest==='string'&&row.reviewRequest.trim().length>=2);
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);
/** Read-only bell projection; leave the editable review context untouched. */
export function foremanNoticesResult(value,org,member){
 if(!id(org)||!id(member)||value?.role!=='team_leader'||value.organizationId!==org||value.membershipId!==member||
    !Array.isArray(value.sites)||!Array.isArray(value.shifts)||value.scopeMonth!=null)return;
 const sites=value.sites.filter(s=>id(s?.id)&&s?.factoryId===org&&typeof s.name==='string').map(({id,factoryId,name})=>({id,factoryId,name}));
 const allowed=new Set(sites.map(s=>s.id)),shifts=[];
 for(const row of value.shifts){
  if(!id(row?.id)||!id(row.membership_id)||!id(row.agency_id)||!allowed.has(row.worksite_id)||row.source!=='self'||!needsForemanReview(row))continue;
  const {localDate,startTime,endTime,startAt,nfcPresence,nfcTaps}=row.data??{};
  shifts.push({id:row.id,membership_id:row.membership_id,agency_id:row.agency_id,worksite_id:row.worksite_id,source:'self',state:'needs-review',sent:false,reviewRequestDeclined:false,reviewRequest:typeof row.reviewRequest==='string'&&row.reviewRequest.trim().length>=2?'ok':null,created_at:row.created_at??null,data:{localDate:localDate??null,startTime:startTime??null,endTime:endTime??null,startAt:startAt??null,nfcPresence:nfcPresence??null,nfcTaps:!!nfcTaps}});
 }
 return {organizationId:org,membershipId:member,role:'team_leader',noticeOnly:true,sites,shifts};
}
