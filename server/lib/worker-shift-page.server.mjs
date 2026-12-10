const id=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const month=v=>typeof v==='string'&&/^(19[0-9]{2}|20[0-9]{2}|21[0-9]{2})-(0[1-9]|1[0-2])$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const time=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const nonnegative=v=>Number.isSafeInteger(v)&&v>=0;
const inputFields=['month','page','includeInternal','includeFactory','focusShift','focusDay'];
const keys=['organizationId','membershipId','month','page','pageCount','total','totals','shifts','reviewRequests'];
export function validWorkerShiftPageInput(v){
 return !!object(v)&&Object.keys(v).every(k=>inputFields.includes(k))&&month(v.month)&&Number.isSafeInteger(v.page)&&v.page>=1&&v.page<=9999
  &&typeof v.includeInternal==='boolean'&&typeof v.includeFactory==='boolean'&&(v.includeInternal||v.includeFactory)
  &&(!Object.hasOwn(v,'focusShift')||id(v.focusShift))&&(!Object.hasOwn(v,'focusDay')||day(v.focusDay)&&v.focusDay.startsWith(v.month+'-'));
}
export function validWorkerShiftPage(r,organizationId,membershipId,selectedMonth){
 if(!object(r)||Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k))
  ||!id(membershipId)||r.organizationId!==organizationId||r.membershipId!==membershipId||r.month!==selectedMonth||!month(r.month)
  ||!nonnegative(r.total)||r.pageCount!==Math.max(1,Math.ceil(r.total/10))||!Number.isSafeInteger(r.page)||r.page<1||r.page>r.pageCount
  ||!object(r.totals)||!['recorded','confirmed','estimated'].every(k=>nonnegative(r.totals[k]))||r.totals.confirmed>r.totals.recorded||r.totals.estimated>r.totals.recorded
  ||!Array.isArray(r.reviewRequests)||r.reviewRequests.length>150||!Array.isArray(r.shifts)||r.shifts.length!==Math.min(10,Math.max(0,r.total-(r.page-1)*10)))return false;
 const seen=new Set();
 return r.shifts.every(s=>{
  if(!id(s?.id)||!id(s.worksiteId)||typeof s.site!=='string'||!Number.isSafeInteger(s.revision)||s.revision<1||!object(s.data)
   ||!day(s.data.localDate)||!s.data.localDate.startsWith(r.month+'-')||!time(s.data.startTime)||!time(s.data.endTime)||!nonnegative(s.data.paidMinutes)||s.data.paidMinutes===0
   ||!(s.source==='internal'?['recorded','archived']:s.source==='factory'?['ready','needs-review','needs-confirmation','disputed','sent']:[]).includes(s.status)
   ||s.dayMark!==undefined&&(!object(s.dayMark)||!Number.isSafeInteger(s.dayMark.total)||s.dayMark.total<2||!Number.isSafeInteger(s.dayMark.index)
    ||s.dayMark.index<1||s.dayMark.index>s.dayMark.total||!['check','overlap','duplicate'].includes(s.dayMark.kind)))return false;
  const key=s.source+'/'+s.id;if(seen.has(key))return false;seen.add(key);return true;
 })&&r.reviewRequests.every(q=>id(q?.id)&&day(q.day)&&q.day.startsWith(r.month+'-')&&time(q.startTime)&&time(q.endTime)&&['pending','rejected'].includes(q.state));
}
