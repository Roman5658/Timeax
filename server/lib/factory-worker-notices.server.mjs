const id=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
/** Strip full-history compatibility response at the server; same input/output as new compact SQL. */
export function workerNoticesResult(value,org,member){
 if(!id(org)||!id(member)||value?.role!=='worker'||value.organizationId!==org||value.membershipId!==member||!Array.isArray(value.shifts)
   ||value.scopeMonth!=null||value.presenceNotices!==undefined&&!Array.isArray(value.presenceNotices))return;
 const shifts=[];
 for(const row of value.shifts){
  if(row?.membership_id!==member||row.agency_id!==org){if(value.noticeOnly===true)return;continue;}
  if(row.state!=='needs-confirmation'||row.sent!==false){if(value.noticeOnly===true)return;continue;}
  const {id:shiftId,revision,needsConfirmationAt,data}=row;
  // Copy only fields used by the existing notice projection; it filters malformed values.
  if(!id(shiftId)||!data||typeof data!=='object')continue;
  shifts.push({id:shiftId,membership_id:member,agency_id:org,state:'needs-confirmation',sent:false,revision,needsConfirmationAt,
    data:{localDate:data.localDate,startTime:data.startTime,endTime:data.endTime}});
 }
 const presenceNotices=(value.presenceNotices??[]).filter(row=>row&&typeof row==='object').map(({id,day,action,at,reason,tentative})=>({id,day,action,at,reason,tentative}));
 return {organizationId:org,membershipId:member,role:'worker',noticeOnly:true,shifts,presenceNotices};
}
