import {factoryHoursCall} from './factory-timecards.ts';
import type {ReportRow,FactoryMonthlyReport} from './timecard-document';

export type AgencySiteSelection={type:'all'}|{type:'selected';workerIds:string[]};
export type AgencySiteScope={worksiteId:string;month:string;selection:AgencySiteSelection};
export type AgencySiteCursor={createdAt:string;id:string};
export type AgencySiteSheetSummary=AgencySiteCursor&{organizationId:string;worksiteId:string;worksiteName:string;month:string;workerCount:number;paidMinutes:number};
export type AgencySitePreview=AgencySiteScope&{organizationId:string;worksiteName:string;rows:ReportRow[];paidMinutes:number;grossMinutes:number;workerCount:number;pendingCount:number;digest:string};
export type SavedAgencySiteSheet=AgencySiteSheetSummary&{state:'saved';snapshot:AgencySitePreview};
export const siteSheetUuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const monthKey=(v:unknown):v is string=>typeof v==='string'&&/^20\d\d-(0[1-9]|1[0-2])$/.test(v);
const integer=(v:unknown,min=0)=>Number.isSafeInteger(v)&&Number(v)>=min;
const clean=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=250&&!/[\p{Cc}\p{Cs}]/u.test(v);
const stamp=(v:unknown):v is string=>typeof v==='string'&&v.length<45&&Number.isFinite(Date.parse(v));
const hasObject=(v:unknown)=>!!v&&typeof v==='object'&&!Array.isArray(v);
const unavailable=()=>Error('unavailable');

function selected(v:unknown):v is AgencySiteSelection{
 const s=v as AgencySiteSelection;
 return hasObject(s)&&(s.type==='all'||s.type==='selected'&&Array.isArray(s.workerIds)&&s.workerIds.length>0&&s.workerIds.length<=100&&new Set(s.workerIds).size===s.workerIds.length&&s.workerIds.every(siteSheetUuid));
}
function selectionKey(s:AgencySiteSelection){return s.type==='all'?'all':[...s.workerIds].sort().join(',')}

export function parseAgencySitePreview(raw:unknown,organizationId:string,expected?:AgencySiteScope):AgencySitePreview{
 const s=raw as AgencySitePreview;
 if(!hasObject(s)||s.organizationId!==organizationId||!siteSheetUuid(s.worksiteId)||!monthKey(s.month)||!clean(s.worksiteName)||
    !selected(s.selection)||!integer(s.pendingCount)||!integer(s.paidMinutes)||!integer(s.grossMinutes)||!integer(s.workerCount)||
    typeof s.digest!=='string'||!/^[a-f0-9]{64}$/.test(s.digest)||!Array.isArray(s.rows)||s.rows.length>10000)throw unavailable();
 if(expected&&(s.worksiteId!==expected.worksiteId||s.month!==expected.month||selectionKey(s.selection)!==selectionKey(expected.selection)))throw unavailable();
 const workers=new Set<string>(),ids=new Set<string>();let paid=0,gross=0;
 const selection=s.selection.type==='selected'?new Set(s.selection.workerIds):undefined;
 for(const row of s.rows){
  const d=row?.data;
  if(!row||!siteSheetUuid(row.id)||ids.has(row.id)||!siteSheetUuid(row.membershipId)||selection&&!selection.has(row.membershipId)||!integer(row.revision,1)||
   !d||!/^\d{4}-\d{2}-\d{2}$/.test(d.localDate)||!d.localDate.startsWith(s.month+'-')||!/^\d\d:\d\d$/.test(d.startTime)||!/^\d\d:\d\d$/.test(d.endTime)||
   d.timeZone!=='Europe/Warsaw'||!integer(d.paidMinutes,1)||!integer(d.grossMinutes,d.paidMinutes)||!integer(d.breakMinutes))throw unavailable();
  ids.add(row.id);workers.add(row.membershipId);paid+=d.paidMinutes;gross+=d.grossMinutes;
 }
 if(s.paidMinutes!==paid||s.grossMinutes!==gross||s.workerCount!==workers.size)throw unavailable();
 return s;
}
function parseSummary(raw:unknown,org:string):AgencySiteSheetSummary{
 const s=raw as AgencySiteSheetSummary;
 if(!hasObject(s)||s.organizationId!==org||!siteSheetUuid(s.id)||!siteSheetUuid(s.worksiteId)||!monthKey(s.month)||
  !clean(s.worksiteName)||!integer(s.workerCount,1)||!integer(s.paidMinutes,1)||!stamp(s.createdAt))throw unavailable();
 return s;
}
export function parseSavedAgencySiteSheet(raw:unknown,organizationId:string,id:string):SavedAgencySiteSheet{
 const meta=parseSummary(raw,organizationId);
 if(meta.id!==id||(raw as SavedAgencySiteSheet).state!=='saved')throw unavailable();
 const snapshot=parseAgencySitePreview((raw as SavedAgencySiteSheet).snapshot,organizationId);
 if(snapshot.worksiteId!==meta.worksiteId||snapshot.month!==meta.month||snapshot.workerCount!==meta.workerCount||snapshot.paidMinutes!==meta.paidMinutes||snapshot.pendingCount)throw unavailable();
 return {...meta,state:'saved',snapshot};
}

export async function previewAgencySiteSheet(org:string,scope:AgencySiteScope,signal:AbortSignal){
 return parseAgencySitePreview(await factoryHoursCall(org,'agency-site-sheet-preview',scope,signal),org,scope);
}
export async function saveAgencySiteSheet(org:string,preview:AgencySitePreview,operationId:string,signal:AbortSignal){
 const {worksiteId,month,selection,digest}=preview;
 const reply=await factoryHoursCall(org,'agency-site-sheet-save',{worksiteId,month,selection,expectedDigest:digest,operationId},signal) as {id?:string;state?:string;organizationId?:string;worksiteId?:string;month?:string;workerCount?:number;paidMinutes?:number};
 if(reply?.organizationId!==org||!siteSheetUuid(reply.id)||reply.state!=='saved'||reply.worksiteId!==worksiteId||reply.month!==month||reply.workerCount!==preview.workerCount||reply.paidMinutes!==preview.paidMinutes)throw unavailable();
 return reply.id;
}
export async function loadAgencySiteSheet(org:string,id:string,signal?:AbortSignal){
 if(!siteSheetUuid(id))throw unavailable();
 return parseSavedAgencySiteSheet(await factoryHoursCall(org,'agency-site-sheet-read/'+id,undefined,signal),org,id);
}
export async function loadAgencySiteSheets(org:string,worksiteId:string,month:string,before:AgencySiteCursor|null,signal:AbortSignal){
 const page=await factoryHoursCall(org,'agency-site-sheet-list',{worksiteId,month,...(before?{before}:{})},signal) as {organizationId?:string;items:unknown[];next:AgencySiteCursor|null};
 if(page?.organizationId!==org||!Array.isArray(page.items)||page.items.length>10)throw unavailable();
 const rows=page.items.map(row=>parseSummary({...row as object,organizationId:(row as AgencySiteSheetSummary)?.organizationId??org},org));
 const ids=new Set<string>();
 for(const row of rows){
  if(row.worksiteId!==worksiteId||row.month!==month||ids.has(row.id))throw unavailable();
  ids.add(row.id);
 }
 const last=rows.at(-1),next=page.next;
 if(next!==null&&(!last||rows.length!==10||next?.id!==last.id||next.createdAt!==last.createdAt))throw unavailable();
 return {items:rows,next};
}

export function agencySiteReport(sheet:SavedAgencySiteSheet):FactoryMonthlyReport{
 const [year,index]=sheet.month.split('-').map(Number);
 const rows=sheet.snapshot.rows.map(r=>({...r,worksiteId:sheet.worksiteId,worksiteName:sheet.worksiteName,factoryReview:'checked' as const}));
 return {source:'factory-monthly',status:'preview',organizationId:sheet.organizationId,worksiteId:'',worksiteName:sheet.worksiteName,
  dateFrom:sheet.month+'-01',dateTo:new Date(Date.UTC(year,index,0)).toISOString().slice(0,10),timeZone:'Europe/Warsaw',paidMinutes:sheet.snapshot.paidMinutes,grossMinutes:sheet.snapshot.grossMinutes,rows,
  checkedCount:rows.length,provisionalRows:[]};
}
