// Home-only projection. A full authorized read during app-first deployment is
// filtered to the same fields; this is never used for recipient/write dialogs.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);
export const validHomeMonth=v=>typeof v==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(v);
const validDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function projectTeamHome(context,org,month){
 if(!context||context.organizationId!==org||!id(context.membershipId)||!['worker','agency_admin'].includes(context.role)||
  !validHomeMonth(month)||!Array.isArray(context.entries)||!Array.isArray(context.sites)||!Array.isArray(context.templates)||!Array.isArray(context.agencySchedule))return;
 const native=context.scopeMonth!==undefined;
 if(native&&context.scopeMonth!==month)return;
 const role=context.role,worker=role==='worker',member=context.membershipId;
 const start=month+'-01',end=new Date(Date.UTC(+month.slice(0,4),+month.slice(5,7),0)).toISOString().slice(0,10);
 const entries=[];
 for(const e of context.entries){
  const payload=e?.payload??{};
  if(!id(e?.id)||!id(e.sender)||e.state!=='active'||typeof e.read!=='boolean'||typeof e.outgoing!=='boolean')continue;
  const absence=e.kind==='absence'&&(worker?e.outgoing&&e.sender===member:!e.outgoing)&&validDay(payload.dateFrom)&&validDay(payload.dateTo)&&payload.dateFrom<=payload.dateTo&&payload.dateFrom<=end&&payload.dateTo>=start;
  const schedule=worker&&e.kind==='schedule'&&!e.outgoing&&validDay(payload.localDate)&&payload.localDate.startsWith(month+'-');
  const message=!worker&&e.kind==='message'&&!e.outgoing&&!e.read;
  if(!absence&&!schedule&&!message)continue;
  entries.push({id:e.id,kind:e.kind,siteId:e.siteId??null,payload:absence?{dateFrom:payload.dateFrom,dateTo:payload.dateTo}:schedule?{localDate:payload.localDate,startTime:payload.startTime,endTime:payload.endTime}:{},state:e.state,revision:e.revision,sender:e.sender,outgoing:e.outgoing,read:e.read,createdAt:e.createdAt,recipientCount:null,recipients:[]});
 }
 const plans=worker?[]:context.agencySchedule.filter(p=>p?.state==='active'&&validDay(p.localDate)&&p.localDate.startsWith(month+'-')).map(p=>({id:p.id,siteId:p.siteId,localDate:p.localDate,startTime:p.startTime,endTime:p.endTime,planBatchId:p.planBatchId,state:p.state,recipients:p.recipients}));
 // Badge keys remain all-period; never infer a total from compact entries.
 const badge=native?context.badge:{organizationId:org,membershipId:member,role,unread:context.unread,keys:context.entries.filter(e=>!e.outgoing&&!e.read).map(e=>(e.kind==='message'?'team-message-':'team-notice-')+e.id)};
 if(!badge||badge.organizationId!==org||badge.membershipId!==member||badge.role!==role)return;
 return {organizationId:org,membershipId:member,role,scopeMonth:month,badge,unread:badge.unread,sites:worker?context.sites:[],entries,recipients:[],templates:worker?context.templates:[],invitations:[],agencySchedule:plans};
}
