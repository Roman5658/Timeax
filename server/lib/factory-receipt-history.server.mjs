import {parseFactoryTeamQuery} from './factory-team-hours.server.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const timestamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(v)&&date(v.slice(0,10))&&Number.isFinite(Date.parse(v));
const label=v=>typeof v==='string'&&v.length>0&&v.length<=250&&!/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(v);
const returnReason=v=>typeof v==='string'&&v.trim()===v&&v.length>=1&&Array.from(v).length<=500&&!/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(v);
const object=(v)=>v&&typeof v==='object'&&!Array.isArray(v);
const allowed=(params,keys)=>[...params.keys()].every(k=>keys.includes(k)&&params.getAll(k).length===1);

export function factoryContextQuery(params){
 if(!allowed(params,['month','workerMonth','workerNotices','foremanNotices','archive'])||params.size>1)return;
 if(params.has('month')||params.has('workerMonth')){const month=params.get('month')??params.get('workerMonth');return /^20\d{2}-(0[1-9]|1[0-2])$/.test(month??'')?{month}:undefined}
 if(params.has('foremanNotices'))return params.get('foremanNotices')==='1'?{foremanNotices:true,archive:'none'}:undefined;
 if(params.has('workerNotices'))return params.get('workerNotices')==='1'?{workerNotices:true}:undefined;
 if(params.has('archive'))return params.get('archive')==='none'?{archive:'none'}:undefined;
 return {};
}
export function factoryReceiptHistoryQuery(params){
 if(!allowed(params,['worksiteId','dateFrom','dateTo','beforeDateTo','beforeCreatedAt','beforeId']))return;
 const query=Object.fromEntries(params);
 if(query.worksiteId!==undefined&&!uuid(query.worksiteId))return;
 if((query.dateFrom!==undefined||query.dateTo!==undefined)&&(!date(query.dateFrom)||!date(query.dateTo)||query.dateFrom>query.dateTo))return;
 if((query.beforeId!==undefined||query.beforeDateTo!==undefined||query.beforeCreatedAt!==undefined)&&
  (!uuid(query.beforeId)||!date(query.beforeDateTo)||!timestamp(query.beforeCreatedAt)))return;
 return query;
}
export function factoryReceiptHistoryResult(result,organizationId,scope,filter){
 if(!object(result)||result.organizationId!==organizationId||!uuid(result.membershipId)||
  (scope.workspaceRole??'agency_admin')!==result.role||scope.workspaceMembershipId!==undefined&&scope.workspaceMembershipId!==result.membershipId||
  !['agency_admin','team_leader'].includes(result.role)||!Array.isArray(result.items)||result.items.length>10)return;
 const seen=new Set(),items=[];
 for(const r of result.items){
  if(!object(r)||!uuid(r.id)||!uuid(r.worksiteId)||!uuid(r.agencyId)||!uuid(r.factoryId)||!date(r.dateFrom)||!date(r.dateTo)||
   r.dateFrom>r.dateTo||!timestamp(r.createdAt)||!label(r.agencyName)||!label(r.factoryName)||!label(r.worksiteName)||
   !Number.isSafeInteger(r.paidMinutes)||r.paidMinutes<1||![null,'pending','approved','returned'].includes(r.agencyApproval)||
   (r.agencyApproval==='returned'?(!returnReason(r.returnReason)||!timestamp(r.returnedAt)):(r.returnReason!=null||r.returnedAt!=null))||
   typeof r.needsReconciliation!=='boolean'||r.needsReconciliation&&r.agencyApproval!=='pending'||seen.has(r.id)||
   result.role==='agency_admin'&&r.agencyId!==organizationId||result.role==='team_leader'&&(r.factoryId!==organizationId||![null,'returned'].includes(r.agencyApproval))||
   filter.worksiteId!==undefined&&r.worksiteId!==filter.worksiteId||
   filter.dateFrom!==undefined&&(r.dateFrom>filter.dateTo||r.dateTo<filter.dateFrom))return;
  seen.add(r.id);
  const {id,worksiteId,agencyId,factoryId,dateFrom,dateTo,createdAt,agencyName,factoryName,worksiteName,paidMinutes,agencyApproval,needsReconciliation}=r;
  items.push({id,worksiteId,agencyId,factoryId,dateFrom,dateTo,createdAt,agencyName,factoryName,worksiteName,paidMinutes,agencyApproval,needsReconciliation,
   ...(agencyApproval==='returned'?{returnReason:r.returnReason,returnedAt:r.returnedAt}:{})});
 }
 const tail=items.at(-1),v=result.next;
 if(v!==null&&(items.length!==10||!object(v)||v.id!==tail.id||v.dateTo!==tail.dateTo||v.createdAt!==tail.createdAt))return;
 const next=v===null?null:{id:v.id,dateTo:v.dateTo,createdAt:v.createdAt};
 return {organizationId,membershipId:result.membershipId,role:result.role,items,next};
}

// Authorize only the query shape used by these read endpoints. The route
// handler still validates the session, exact role and membership for every read.
export function isScopedFactoryReceiptRead(method,url){
 if(method!=='GET'||!url.search||url.search.length>384)return false;
 const match=url.pathname.match(/^\/api\/factory-timecards\/([0-9a-f-]+)\/(context|receipt-history)$/);
 return !!match&&uuid(match[1])&&!!(match[2]==='context'?(factoryContextQuery(url.searchParams)??parseFactoryTeamQuery(url.searchParams)):factoryReceiptHistoryQuery(url.searchParams));
}
