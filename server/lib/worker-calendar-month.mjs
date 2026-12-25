/** A monthly context is an authorized read; this projection never changes any row or payroll data. */
export function workerCalendarMonthTotals(kind,context,month){
 if(context?.role!=='worker'||!Array.isArray(context.shifts)||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))return;
 let recorded=0,pending=0,disputed=0;
 for(const row of context.shifts){
  const d=row?.data,belongs=kind==='internal'?row?.membershipId===context.membershipId:row?.membership_id===context.membershipId&&row?.agency_id===context.organizationId;
  if(!belongs||typeof d?.localDate!=='string'||!d.localDate.startsWith(month+'-')||!Number.isSafeInteger(d?.paidMinutes)||d.paidMinutes<1
      ||!/^\d\d:\d\d$/.test(d.startTime)||!/^\d\d:\d\d$/.test(d.endTime))return;
  if(kind==='internal'){recorded+=d.paidMinutes;continue;}
  if(row.sent!==true&&row.sent!==false)return;
  if(row.sent||row.state==='ready'||row.source==='self'&&!row.sent&&row.state==='needs-review'&&d.nfcPresence!=='pending')recorded+=d.paidMinutes;
  if(!row.sent&&row.state==='needs-confirmation')pending++;
  if(!row.sent&&row.state==='disputed')disputed++;
 }
 if(kind==='internal')pending=(context.reviewRequests??[]).filter(r=>r.state==='pending'&&r.workerResponse==='waiting'&&r.day.startsWith(month+'-')).length;
 const result={recorded,pending,disputed,shifts:context.shifts.length};
 return Object.values(result).every(Number.isSafeInteger)?result:undefined;
}
