import type {AgencyReceiptDetail} from './factory-receipt-history.ts';
import {validPayrollMonth,type SiteSheetPayrollWorkers} from './site-sheet-payroll-scope.ts';

const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
export type ReceiptPayrollRequest={id:string;month:string};
export function receiptPayrollRequest(search:string):ReceiptPayrollRequest|null|undefined{
 const query=new URLSearchParams(search);
 if(!query.has('receipt'))return undefined;
 const ids=query.getAll('receipt'),months=query.getAll('factoryMonth');
 return ids.length===1&&months.length===1&&uuid(ids[0])&&validPayrollMonth(months[0])&&!query.has('timecard')&&!query.has('siteSheet')
  ?{id:ids[0],month:months[0]}:null;
}
export function receivedPayrollScopes(detail:AgencyReceiptDetail,organizationId:string):SiteSheetPayrollWorkers[]{
 const {snapshot}=detail;
 if(!uuid(detail.id)||!uuid(organizationId)||snapshot.organizationId!==organizationId||
    snapshot.source!=='connected-factory'||snapshot.status!=='received'||
    (detail.agencyApproval!=='approved'&&detail.agencyApproval!==null))return [];
 const months=new Map<string,Set<string>>();
 for(const row of snapshot.rows){
  const month=row.data.localDate.slice(0,7);
  if(!validPayrollMonth(month)||row.data.localDate<snapshot.dateFrom||row.data.localDate>snapshot.dateTo||!uuid(row.membershipId))return [];
  if(row.data.paidMinutes<=0)continue;
  const ids=months.get(month)??new Set<string>();
  ids.add(row.membershipId);
  months.set(month,ids);
 }
 return [...months].sort(([a],[b])=>a.localeCompare(b))
  .map(([month,ids])=>({id:detail.id,month,name:snapshot.worksiteName,workerIds:[...ids].sort()}));
}
export function receivedPayrollWorkers(detail:AgencyReceiptDetail,organizationId:string,request:ReceiptPayrollRequest){
 if(detail.id!==request.id)throw Error('unavailable');
 const scope=receivedPayrollScopes(detail,organizationId).find(s=>s.month===request.month);
 if(!scope)throw Error('unavailable');
 return scope;
}
export function payrollNameMatches(name:string,query:string){
 const key=(value:string)=>value.normalize('NFKD').toLowerCase().replace(/ł/g,'l').replace(/\p{M}/gu,'').trim().replace(/\s+/gu,' ');
 return key(query).split(' ').every(word=>key(name).includes(word));
}
export const receivedPayrollCopy=(language:string)=>({
 ru:{heading:'Работники из полученного табеля',issued:'Расчётный листок за этот месяц уже выдан. Новые часы нельзя добавить в выданный листок или отправить ещё раз вместе со старыми.'},
 uk:{heading:'Працівники з отриманого табеля',issued:'Розрахунковий листок за цей місяць уже видано. Нові години не можна додати до виданого листка або надіслати ще раз разом зі старими.'},
 pl:{heading:'Pracownicy z otrzymanej ewidencji',issued:'Pasek za ten miesiąc został już wystawiony. Nowych godzin nie można dopisać do wystawionego paska ani wysłać ponownie razem z poprzednimi godzinami.'},
 en:{heading:'Workers in this received timesheet',issued:'A payslip has already been issued for this month. New hours cannot be added to the issued payslip or sent again with the original hours.'}
 } as const)[language.split('-')[0] as 'ru'|'uk'|'pl'|'en']??{heading:'Workers in this received timesheet',issued:'A payslip has already been issued for this month. New hours cannot be added to the issued payslip or sent again with the original hours.'};
