import {normalizeTimecard} from './timecards.server.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const month=v=>typeof v==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(v);
const clean=(v,min=2,max=500)=>typeof v==='string'&&v.trim().length>=min&&v.length<=max&&!/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(v);
const timestamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v));
const number=(v,min=0,max=1e9)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const has=(v,k)=>v!=null&&Object.hasOwn(v,k);
const read=['own-staff-sheet-read','own-staff-payslip-read','own-staff-delivery-read'];
const shift=['own-staff-record','own-staff-correct','own-staff-approve','own-staff-cancel'];
const timesheet=['own-staff-sheet-preview','own-staff-save-sheet'];
const delivery=['own-staff-delivery-preview','own-staff-send-sheet','own-staff-approve-delivery','own-staff-return-delivery'];
const pay=['own-staff-save-payslip','own-staff-issue-payslip'];
export const ownStaffActions=['own-staff-context','own-staff-history',...read,...shift,...timesheet,...delivery,...pay];
export const ownStaffRoute=ownStaffActions.map(a=>read.includes(a)?a+'/[0-9a-f-]+':a).join('|');
export const ownStaffReadAction=a=>read.includes(a);
export const ownStaffAction=a=>ownStaffActions.includes(a);
const permissions={
 factory_admin:new Set(ownStaffActions.filter(a=>!['own-staff-delivery-preview','own-staff-send-sheet'].includes(a))),
 team_leader:new Set(['own-staff-context','own-staff-history','own-staff-record','own-staff-correct','own-staff-cancel','own-staff-delivery-preview','own-staff-send-sheet','own-staff-delivery-read']),
 worker:new Set(['own-staff-context','own-staff-history','own-staff-record','own-staff-correct','own-staff-payslip-read'])
};
export function ownStaffAllowed(role,action,method){
 return Object.hasOwn(permissions,role)&&permissions[role].has(action)&&(ownStaffReadAction(action)?method==='GET':method==='POST');
}
const cursor=v=>exact(v,['createdAt','id'])&&timestamp(v.createdAt)&&uuid(v.id);
const workers=a=>Array.isArray(a)&&a.length<=200&&a.length>0&&a.every(uuid)&&new Set(a).size===a.length;
const deduction=d=>exact(d,['name','cents'])&&clean(d.name,2,80)&&number(d.cents,1);
const withinMonth=(d,m)=>typeof d==='string'&&d.startsWith(m+'-')&&/^20\d{2}-\d{2}-\d{2}$/.test(d)&&
 Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const datedRates=(rows,m,snapshot=false)=>Array.isArray(rows)&&rows.length<=31&&rows.every((r,i)=>
 exact(r,['from','to','rateCents',...(snapshot?['paidMinutes']:[])])&&withinMonth(r.from,m)&&withinMonth(r.to,m)&&
 r.from<=r.to&&(!i||rows[i-1].to<r.from)&&number(r.rateCents,1,1e6)&&(!snapshot||number(r.paidMinutes,0,527040)));
const weightedGrossMatches=r=>{
 if(!has(r,'rateOverrides'))return Math.floor((r.paidMinutes*r.rateCents+30)/60)===r.grossCents;
 if(!datedRates(r.rateOverrides,r.month,true)||!r.rateOverrides.length)return false;
 const covered=r.rateOverrides.reduce((m,p)=>m+p.paidMinutes,0);
 const weighted=r.rateOverrides.reduce((v,p)=>v+p.rateCents*p.paidMinutes,(r.paidMinutes-covered)*r.rateCents);
 return covered<=r.paidMinutes&&Math.floor((weighted+30)/60)===r.grossCents;
};
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function ownStaffInput(action,b,role){
 const shiftCreate=action==='own-staff-record',shiftCorrect=action==='own-staff-correct';
 if(shiftCreate||shiftCorrect){
  const special=role==='worker'?[]:['workerId'];
  const keys=['worksiteId','operationId','localDate','startTime','endTime','breakStatus','breakMinutes','breakTreatment','comment',...special,...(shiftCorrect?['id','revision','reason']:[])];
  if(!exact(b,keys)||(role!=='worker'&&!uuid(b.workerId))||typeof b.localDate!=='string'||!b.localDate.startsWith('20'))return;
  const {workerId,...fields}=b,s=normalizeTimecard(fields,shiftCorrect);
  return s&&{...s,...(workerId?{workerId}:{})};
 }
 if(action==='own-staff-context')return exact(b,['month'])&&month(b.month)?b:undefined;
 if(action==='own-staff-history'){
  if(!exact(b,['kind',...(has(b,'month')?['month']:[]),...(has(b,'before')?['before']:[])])||
   (role==='worker'?b.kind!=='payslips':role==='team_leader'?b.kind!=='deliveries':!['timesheets','payslips','deliveries'].includes(b.kind))||
   has(b,'month')&&!month(b.month)||has(b,'before')&&!cursor(b.before))return;
  return b;
 }
 if([...timesheet,'own-staff-delivery-preview','own-staff-send-sheet'].includes(action)){
  const site=delivery.includes(action),save=['own-staff-save-sheet','own-staff-send-sheet'].includes(action);
  if(!exact(b,['month',...(site?['worksiteId']:[]),...(has(b,'workerIds')?['workerIds']:[]),...(save?['expectedDigest','operationId']:[])])||
   !month(b.month)||site&&!uuid(b.worksiteId)||has(b,'workerIds')&&!workers(b.workerIds)||save&&(!hex(b.expectedDigest)||!uuid(b.operationId)))return;
  return b;
 }
 if(action==='own-staff-save-payslip'){
  if(!exact(b,['operationId','revision','month','workerId','sheetId','rateCents','deductions',...(has(b,'rateOverrides')?['rateOverrides']:[])])||!uuid(b.operationId)||!number(b.revision)||
   !month(b.month)||!uuid(b.workerId)||!uuid(b.sheetId)||!number(b.rateCents,1,1e6)||!Array.isArray(b.deductions)||b.deductions.length>20||
   !b.deductions.every(deduction)||has(b,'rateOverrides')&&!datedRates(b.rateOverrides,b.month))return;
  return b;
 }
 const wantsReason=action==='own-staff-cancel'||action==='own-staff-return-delivery';
 const wantConfirm=action==='own-staff-issue-payslip';
 if(!exact(b,['id','revision','operationId',...(wantsReason?['reason']:[]),...(wantConfirm?['confirmed']:[])])||!uuid(b.id)||!uuid(b.operationId)||
  !number(b.revision,1)||wantsReason&&!clean(b.reason)||wantConfirm&&b.confirmed!==true)return;
 return wantsReason?{...b,reason:b.reason.trim()}:b;
}
const isShift=(r,o,m)=>r?.organizationId===o&&uuid(r.id)&&uuid(r.worksiteId)&&uuid(r.membershipId)&&(!m||m===r.membershipId)&&
 number(r.revision,1)&&['manual','nfc'].includes(r.source)&&['pending','approved','cancelled'].includes(r.status)&&
 typeof r.data?.localDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.data.localDate)&&timestamp(r.data.startAt)&&timestamp(r.data.endAt)&&
 number(r.data.paidMinutes,1,1440)&&number(r.data.grossMinutes,r.data.paidMinutes,1440);
const isPay=(r,o,w)=>r?.organizationId===o&&uuid(r.id)&&uuid(r.workerId)&&(!w||w===r.workerId)&&uuid(r.sheetId)&&month(r.month)&&number(r.revision,1)&&
 number(r.rateCents,1,1e6)&&number(r.paidMinutes,1,527040)&&number(r.grossCents,1)&&number(r.netCents)&&number(r.deductionCents)&&
 r.grossCents-r.netCents===r.deductionCents&&weightedGrossMatches(r)&&
 Array.isArray(r.deductions)&&r.deductions.every(deduction)&&r.deductions.reduce((sum,d)=>sum+d.cents,0)===r.deductionCents&&
 (r.state==='draft'?r.issuedAt===null:r.state==='issued'&&timestamp(r.issuedAt));
const isDelivery=r=>uuid(r?.id)&&uuid(r.worksiteId)&&uuid(r.leaderId)&&month(r.month)&&timestamp(r.createdAt)&&
 number(r.revision,1)&&(['pending','approved'].includes(r.state)?r.reason===null:r.state==='returned'&&clean(r.reason));
const totals=(r,o,input)=>r?.organizationId===o&&month(r.month)&&(!input.month||r.month===input.month)&&
 (!input.worksiteId||r.worksiteId===input.worksiteId)&&Array.isArray(r.workerIds)&&r.workerIds.every(uuid)&&
 Array.isArray(r.rows)&&r.rows.every(s=>isShift(s,o)&&r.workerIds.includes(s.membershipId)&&s.data.localDate.startsWith(r.month+'-')&&
 (!r.worksiteId||s.worksiteId===r.worksiteId)&&(!input.workerIds||input.workerIds.includes(s.membershipId)))&&
 number(r.pendingCount)&&hex(r.digest)&&number(r.paidMinutes)&&number(r.grossMinutes)&&
 r.rows.reduce((s,x)=>s+x.data.paidMinutes,0)===r.paidMinutes&&r.rows.reduce((s,x)=>s+x.data.grossMinutes,0)===r.grossMinutes;

export function ownStaffResult(action,r,org,input,role,membershipId,recordId){
 const w=role==='worker'?membershipId:undefined;
 if(action==='own-staff-context')return r?.organizationId===org&&r.membershipId===membershipId&&r.role===role&&r.month===input.month&&r.ownStaffEnabled===true&&
  (!has(r,'datedRatesEnabled')||role==='factory_admin'&&r.datedRatesEnabled===true)&&
  Array.isArray(r.sites)&&r.sites.every(x=>uuid(x?.id)&&clean(x.name,1,250)&&(!has(x,'nfc')||typeof x.nfc==='boolean'))&&
  Array.isArray(r.workers)&&r.workers.every(x=>uuid(x?.id)&&(!w||x.id===w)&&typeof x.name==='string'&&Array.isArray(x.worksiteIds)&&x.worksiteIds.every(uuid))&&
  Array.isArray(r.shifts)&&r.shifts.every(x=>isShift(x,org,w)&&x.data.localDate.startsWith(input.month+'-'))&&
  Array.isArray(r.drafts)&&(role==='factory_admin'?r.drafts.every(x=>isPay(x,org)&&x.state==='draft'):!r.drafts.length)&&
  Array.isArray(r.deliveries)&&r.deliveries.length<=10&&r.deliveries.every(x=>isDelivery(x)&&(role==='factory_admin'||role==='team_leader'&&x.leaderId===membershipId));
 if(action==='own-staff-cancel')return isShift(r,org)&&r.id===input.id&&r.revision===input.revision+1&&r.status==='cancelled';
 if(shift.includes(action))return isShift(r,org,w)&&(!input.id||r.id===input.id)&&(!input.workerId||r.membershipId===input.workerId);
 if(pay.includes(action)||action==='own-staff-payslip-read')
  return isPay(r,org,w)&&(!recordId||r.id===recordId)&&(!input.id||r.id===input.id)&&(!input.workerId||r.workerId===input.workerId)&&
   (action!=='own-staff-save-payslip'||r.rateCents===input.rateCents&&r.sheetId===input.sheetId&&r.month===input.month&&
    (!has(input,'rateOverrides')||input.rateOverrides.length===(r.rateOverrides?.length??0)&&
     input.rateOverrides.every((p,i)=>['from','to','rateCents'].every(k=>p[k]===r.rateOverrides[i][k]))))&&
   (role!=='worker'||r.state==='issued');
 if(action==='own-staff-history')return r?.organizationId===org&&r.kind===input.kind&&Array.isArray(r.items)&&r.items.length<=10&&
  r.items.every(x=>uuid(x?.id)&&month(x.month)&&(!input.month||input.month===x.month)&&timestamp(x.createdAt)&&number(x.paidMinutes)&&
   (input.kind==='payslips'?uuid(x.workerId)&&(!w||x.workerId===w):input.kind!=='deliveries'||role!=='team_leader'||x.leaderId===membershipId))&&
  (r.next===null||r.items.length===10&&cursor(r.next)&&r.next.id===r.items.at(-1).id&&r.next.createdAt===r.items.at(-1).createdAt);
 return totals(r,org,input)&&(!recordId||r.id===recordId)&&(!input.id||r.id===input.id)&&
  (action==='own-staff-sheet-preview'||action==='own-staff-delivery-preview'||(
   uuid(r.id)&&timestamp(r.createdAt)&&(timesheet.includes(action)||action==='own-staff-sheet-read'?r.state==='saved':
     isDelivery(r)&&(role!=='team_leader'||r.leaderId===membershipId))));
}
