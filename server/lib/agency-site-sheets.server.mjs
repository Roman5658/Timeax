const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const md=v=>typeof v==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v));
const money=v=>Number.isSafeInteger(v)&&v>=0;
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,k)=>obj(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=250&&!/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(v);
const selection=v=>exact(v,['type'])&&v.type==='all'||exact(v,['type','workerIds'])&&v.type==='selected'&&Array.isArray(v.workerIds)&&v.workerIds.length>0&&v.workerIds.length<=200&&v.workerIds.every(uuid)&&new Set(v.workerIds).size===v.workerIds.length;
const cursor=v=>exact(v,['createdAt','id'])&&stamp(v.createdAt)&&uuid(v.id);
export const agencySiteSheetAction=a=>['agency-site-sheet-preview','agency-site-sheet-save','agency-site-sheet-list','agency-site-sheet-read'].includes(a);
export function agencySiteSheetInput(action,v){
 if(!obj(v)||!uuid(v.worksiteId)||!md(v.month))return false;
 if(action==='agency-site-sheet-list')return exact(v,['worksiteId','month'])||exact(v,['worksiteId','month','before'])&&cursor(v.before);
 if(!selection(v.selection))return false;
 if(action==='agency-site-sheet-preview')return exact(v,['worksiteId','month','selection']);
 return action==='agency-site-sheet-save'&&exact(v,['worksiteId','month','selection','operationId','expectedDigest'])&&uuid(v.operationId)&&digest(v.expectedDigest);
}
const scope=(r,o,input)=>obj(r)&&r.organizationId===o&&uuid(r.worksiteId)&&md(r.month)&&(!input?.worksiteId||r.worksiteId===input.worksiteId)&&(!input?.month||r.month===input.month);
const counts=v=>money(v.workerCount)&&money(v.paidMinutes);
const sameSelection=(a,b)=>a.type===b.type&&(a.type==='all'||a.workerIds.length===b.workerIds.length&&a.workerIds.every(i=>b.workerIds.includes(i)));
const meta=(r,o,input)=>scope(r,o,input)&&uuid(r.id)&&text(r.worksiteName)&&stamp(r.createdAt)&&counts(r);
const validDay=(v,month)=>typeof v==='string'&&v.startsWith(month+'-')&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
function preview(r,o,input){
 if(!exact(r,['organizationId','worksiteId','worksiteName','month','selection','rows','paidMinutes','grossMinutes','workerCount','pendingCount','digest'])||
  !scope(r,o,input)||!text(r.worksiteName)||!selection(r.selection)||input?.selection&&!sameSelection(r.selection,input.selection)||
  !counts(r)||!money(r.grossMinutes)||r.grossMinutes<r.paidMinutes||!money(r.pendingCount)||!digest(r.digest)||!Array.isArray(r.rows))return false;
 const seen=new Set(),workers=new Set();let minutes=0,gross=0;
 for(const row of r.rows){
  const d=row?.data,g=d?.grossMinutes??d?.paidMinutes;
  if(!obj(row)||!uuid(row.id)||seen.has(row.id)||!uuid(row.membershipId)||!Number.isSafeInteger(row.revision)||row.revision<1||!obj(d)||
   !validDay(d.localDate,r.month)||!money(d.paidMinutes)||!money(g)||g<d.paidMinutes||!stamp(d.startAt)||!stamp(d.endAt)||
   r.selection.type==='selected'&&!r.selection.workerIds.includes(row.membershipId))return false;
  seen.add(row.id);workers.add(row.membershipId);minutes+=d.paidMinutes;gross+=g;
 }
 return workers.size===r.workerCount&&minutes===r.paidMinutes&&gross===r.grossMinutes;
}
export function agencySiteSheetResult(action,r,organizationId,input,recordId){
 if(action==='agency-site-sheet-preview')return preview(r,organizationId,input);
 if(action==='agency-site-sheet-save')return exact(r,['organizationId','id','state','worksiteId','month','workerCount','paidMinutes'])&&
   scope(r,organizationId,input)&&uuid(r.id)&&r.state==='saved'&&counts(r)&&r.workerCount>0;
 if(action==='agency-site-sheet-read')return exact(r,['organizationId','id','state','worksiteId','worksiteName','month','workerCount','paidMinutes','createdAt','snapshot'])&&
   meta(r,organizationId,input)&&r.id===recordId&&r.state==='saved'&&preview(r.snapshot,organizationId,r)&&r.snapshot.pendingCount===0&&
   r.snapshot.worksiteName===r.worksiteName&&r.snapshot.workerCount===r.workerCount&&r.snapshot.paidMinutes===r.paidMinutes&&r.workerCount>0;
 if(!exact(r,['organizationId','items','next'])||r.organizationId!==organizationId||!Array.isArray(r.items)||r.items.length>10||
  !r.items.every(x=>exact(x,['organizationId','id','worksiteId','worksiteName','month','workerCount','paidMinutes','createdAt'])&&meta(x,organizationId,input)&&x.workerCount>0)
  ||new Set(r.items.map(i=>i.id)).size!==r.items.length)return false;
 const tail=r.items.at(-1);
 return r.next===null||r.items.length===10&&cursor(r.next)&&tail.id===r.next.id&&tail.createdAt===r.next.createdAt;
}
