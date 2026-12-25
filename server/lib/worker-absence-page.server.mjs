const id=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,ks)=>object(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const cursor=v=>exact(v,['dateFrom','dateTo','id'])&&day(v.dateFrom)&&day(v.dateTo)&&v.dateFrom<=v.dateTo&&id(v.id);
const compare=(a,b)=>b.dateFrom.localeCompare(a.dateFrom)||b.dateTo.localeCompare(a.dateTo)||a.id.localeCompare(b.id);
export function validWorkerAbsencePageInput(v){
 return exact(v,['workerId','siteId','before'])&&id(v.workerId)&&(v.siteId===null||id(v.siteId))&&(v.before===null||cursor(v.before));
}
const ownContext=(v,org,s)=>object(v)&&v.organizationId===org&&v.role==='agency_admin'&&id(v.membershipId)&&s.workspaceRole==='agency_admin'&&s.workspaceMembershipId===v.membershipId;
export function validateWorkerAbsencePage(v,org,s,filter){
 if(!ownContext(v,org,s)||v.workerId!==filter.workerId||v.siteId!==filter.siteId||!Array.isArray(v.items)||v.items.length>10)return;
 const items=[],seen=new Set();
 for(const x of v.items){
  if(!object(x)||!id(x.id)||seen.has(x.id)||!day(x.dateFrom)||!day(x.dateTo)||x.dateFrom>x.dateTo||!['active','cancelled'].includes(x.state)
   ||x.siteId!==null&&!id(x.siteId)||filter.siteId!==null&&x.siteId!==filter.siteId||typeof x.siteName!=='string'||x.siteName.length>500
   ||filter.before&&compare(filter.before,x)>=0||items.length&&compare(items.at(-1),x)>=0)return;
  seen.add(x.id);const {id:entryId,dateFrom,dateTo,state,siteId,siteName}=x;items.push({id:entryId,dateFrom,dateTo,state,siteId,siteName});
 }
 const tail=items.at(-1),next=v.next;
 if(next!==null&&(!cursor(next)||items.length!==10||next.id!==tail.id||next.dateFrom!==tail.dateFrom||next.dateTo!==tail.dateTo))return;
 return {organizationId:org,membershipId:v.membershipId,role:'agency_admin',workerId:filter.workerId,siteId:filter.siteId,items,next};
}
/** App-first rollout only: use precisely the existing full-context absence selection. */
export function projectLegacyWorkerAbsencePage(full,org,s,filter){
 if(!ownContext(full,org,s)||!Array.isArray(full.entries)||!Array.isArray(full.sites)||!Array.isArray(full.recipients))return;
 const names=new Map(full.sites.filter(x=>id(x?.id)&&typeof x.name==='string').map(x=>[x.id,x.name]));
 const ownWorker=full.recipients.some(r=>r?.id===filter.workerId&&r.role==='worker'&&r.organizationId===org);
 const rows=[];
 for(const x of full.entries){
  if(!ownWorker||x?.kind!=='absence'||x.outgoing!==false||x.sender!==filter.workerId||filter.siteId!==null&&x.siteId!==filter.siteId)continue;
  const {dateFrom,dateTo}=x.payload??{};
  if(!id(x.id)||!day(dateFrom)||!day(dateTo)||dateFrom>dateTo||!['active','cancelled'].includes(x.state)||x.siteId!==null&&!id(x.siteId))return;
  const row={id:x.id,dateFrom,dateTo,state:x.state,siteId:x.siteId,siteName:names.get(x.siteId)??''};
  if(!filter.before||compare(filter.before,row)<0)rows.push(row);
 }
 rows.sort(compare);
 const items=rows.slice(0,10),last=items.at(-1);
 return {organizationId:org,membershipId:full.membershipId,role:'agency_admin',workerId:filter.workerId,siteId:filter.siteId,items,
  next:rows.length>10?{id:last.id,dateFrom:last.dateFrom,dateTo:last.dateTo}:null};
}
