import {retryableStatus,TemporaryReadError} from './retry-read.ts';
import {parseFactorySnapshot,type FactorySnapshot} from './factory-timecards.ts';

export type FactoryReceiptCursor={dateTo:string;createdAt:string;id:string};
export type FactoryReceiptHistoryItem=FactoryReceiptCursor&{
 worksiteId:string;agencyId:string;factoryId:string;dateFrom:string;agencyName:string;factoryName:string;worksiteName:string;
 paidMinutes:number;agencyApproval:'pending'|'approved'|'returned'|null;returnReason?:string;returnedAt?:string;needsReconciliation:boolean;
};
export type FactoryReceiptHistoryPage={organizationId:string;membershipId:string;role:'agency_admin'|'team_leader';items:FactoryReceiptHistoryItem[];next:FactoryReceiptCursor|null};
export type FactoryReceiptHistoryFilters={dateFrom?:string;dateTo?:string;worksiteId?:string};
export type AgencyReceiptDetail={id:string;snapshot:FactorySnapshot;agencyApproval:'pending'|'approved'|'returned'|null;returnReason?:string;returnedAt?:string;reconcileRows:string[]};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const date=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const timestamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(v)&&date(v.slice(0,10))&&Number.isFinite(Date.parse(v));
const label=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=250&&!/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(v);

function returnMeta(row:{agencyApproval?:unknown;returnReason?:unknown;returnedAt?:unknown}){
 if(row.agencyApproval!=='returned')return row.returnReason==null&&row.returnedAt==null;
 return typeof row.returnReason==='string'&&row.returnReason.trim().length>=2&&row.returnReason.length<=500&&timestamp(row.returnedAt);
}

export function parseFactoryReceiptHistoryPage(value:unknown,organizationId:string,role:FactoryReceiptHistoryPage['role'],filters:FactoryReceiptHistoryFilters={}):FactoryReceiptHistoryPage{
 const page=value as FactoryReceiptHistoryPage;
 if(!page||page.organizationId!==organizationId||!uuid(page.membershipId)||page.role!==role||!Array.isArray(page.items)||page.items.length>10)
  throw Error('unavailable');
 const seen=new Set<string>();
 for(const item of page.items){
  if(!item||!uuid(item.id)||!uuid(item.worksiteId)||!uuid(item.agencyId)||!uuid(item.factoryId)||
   !date(item.dateFrom)||!date(item.dateTo)||item.dateFrom>item.dateTo||!timestamp(item.createdAt)||!label(item.worksiteName)||
   !label(item.agencyName)||!label(item.factoryName)||!Number.isSafeInteger(item.paidMinutes)||item.paidMinutes<1||
   ![null,'pending','approved','returned'].includes(item.agencyApproval)||!returnMeta(item)||typeof item.needsReconciliation!=='boolean'||
   item.needsReconciliation&&item.agencyApproval!=='pending'||seen.has(item.id)||role==='agency_admin'&&item.agencyId!==organizationId||
   role==='team_leader'&&(item.factoryId!==organizationId||item.agencyApproval!==null&&item.agencyApproval!=='returned')||filters.worksiteId&&item.worksiteId!==filters.worksiteId||
   filters.dateFrom&&item.dateTo<filters.dateFrom||filters.dateTo&&item.dateFrom>filters.dateTo)throw Error('unavailable');
  seen.add(item.id);
 }
 if(page.next!==null){
  const tail=page.items.at(-1),v=page.next;
  if(!v||page.items.length!==10||v.id!==tail?.id||v.dateTo!==tail.dateTo||v.createdAt!==tail.createdAt)throw Error('unavailable');
 }
 return page;
}

export async function loadFactoryReceiptPage(organizationId:string,role:FactoryReceiptHistoryPage['role'],filters:FactoryReceiptHistoryFilters,before:FactoryReceiptCursor|null,signal?:AbortSignal):Promise<FactoryReceiptHistoryPage>{
 if(!uuid(organizationId)||filters.worksiteId!==undefined&&!uuid(filters.worksiteId)||
   (filters.dateFrom!==undefined||filters.dateTo!==undefined)&&(!date(filters.dateFrom)||!date(filters.dateTo)||filters.dateFrom>filters.dateTo)||
   before&&(!date(before.dateTo)||!timestamp(before.createdAt)||!uuid(before.id)))throw Error('invalid');
 const params=new URLSearchParams();
 if(filters.worksiteId)params.set('worksiteId',filters.worksiteId);
 if(filters.dateFrom&&filters.dateTo){params.set('dateFrom',filters.dateFrom);params.set('dateTo',filters.dateTo)}
 if(before){params.set('beforeDateTo',before.dateTo);params.set('beforeCreatedAt',before.createdAt);params.set('beforeId',before.id)}
 const response=await fetch('/api/factory-timecards/'+organizationId+'/receipt-history'+(params.size?'?'+params:''),
  {method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json'},signal});
 if(retryableStatus(response.status))throw new TemporaryReadError();
 if(!response.ok||response.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error(response.status===401?'login':response.status===403?'denied':'unavailable');
 return parseFactoryReceiptHistoryPage(await response.json(),organizationId,role,filters);
}

export function parseAgencyReceiptDetail(value:unknown,organizationId:string,expectedId:string):AgencyReceiptDetail{
 const d=value as {id?:string;snapshot?:unknown;agencyApproval?:'pending'|'approved'|'returned'|null;returnReason?:unknown;returnedAt?:unknown;reconcileRows?:unknown};
 if(!uuid(expectedId)||d?.id!==expectedId||![null,'pending','approved','returned'].includes(d.agencyApproval??null)||!returnMeta(d)||
  d.agencyApproval===undefined||!Array.isArray(d.reconcileRows)||d.agencyApproval!=='pending'&&d.reconcileRows.length)throw Error('unavailable');
 const snapshot=parseFactorySnapshot(d.snapshot);
 const ids=new Set(snapshot.rows.map(r=>r.id));
 if(snapshot.organizationId!==organizationId||new Set(d.reconcileRows).size!==d.reconcileRows.length||
  d.reconcileRows.some(r=>!uuid(r)||!ids.has(r)))throw Error('denied');
 return {id:expectedId,snapshot,agencyApproval:d.agencyApproval,reconcileRows:d.reconcileRows,...(d.agencyApproval==='returned'&&{returnReason:d.returnReason as string,returnedAt:d.returnedAt as string})};
}
