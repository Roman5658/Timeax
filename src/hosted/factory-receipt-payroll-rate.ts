import {scopeCanonicalMonthPayroll} from './site-sheet-payroll-scope.ts';
import type {FactorySnapshot} from './factory-timecards.ts';
import type {PayContext,PaySource} from './payslips.ts';
import type {PayEstimateSetting} from './pay-estimate-settings.ts';
import {buildSimpleIssuePlan,existingSimpleValues,issueSimplePlans,scopeSimplePayslipGroups,simpleSavedGrossRate,simpleSourceGroups,simpleTimecardDefaults,type SimpleTarget} from './payslips-send.ts';

export type ReceiptPayrollScope={organizationId:string}&({receiptId:string;snapshot:FactorySnapshot;month?:never;workerIds?:never}|{month:string;receiptId?:never;snapshot?:never;workerIds?:readonly string[]});
export type ReceiptPayrollRead={context:PayContext;defaults:PayEstimateSetting[]};
const uid=(v:string)=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);

function sameReceiptWorker(source:PaySource,snapshot:FactorySnapshot){
 const rows=snapshot.rows.filter(r=>r.membershipId===source.workerKey);
 const reported=new Map(rows.map(r=>[r.id,r]));
 const seen=new Set<string>();
 return rows.length>0&&reported.size===rows.length&&source.rows.length===reported.size&&
  source.rows.every(r=>{
   const row=reported.get(r.id);
   if(!row||seen.has(r.id))return false;
   seen.add(r.id);
   return r.revision===row.revision&&r.data.localDate===row.data.localDate&&r.data.paidMinutes===row.data.paidMinutes&&
    r.data.startAt===row.data.startAt&&r.data.endAt===row.data.endAt;
  });
}
export function factoryReceiptPayrollGroup(scope:ReceiptPayrollScope,context:PayContext){
 const {organizationId,receiptId,snapshot}=scope;
 if(scope.month!==undefined){
  if(!uid(organizationId)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(scope.month)||context.organizationId!==organizationId||context.role!=='agency_admin')return;
  const groups=scopeCanonicalMonthPayroll(simpleSourceGroups(context),scope.month,scope.workerIds).filter(group=>group.dateFrom===scope.month+'-01');
  if(scope.workerIds!==undefined&&!groups[0]?.targets.length)return;
  return groups.length===1?groups[0]:undefined;
 }
 if(receiptId===undefined||snapshot===undefined||!uid(organizationId)||!uid(receiptId)||snapshot.organizationId!==organizationId||
  snapshot.source!=='connected-factory'||snapshot.status!=='received'||context.organizationId!==organizationId||context.role!=='agency_admin')return;
 const [group]=scopeSimplePayslipGroups(simpleSourceGroups(context),receiptId);
 if(!group||group.kind!=='factory'||group.siteId!==snapshot.worksiteId||
  group.dateFrom!==snapshot.dateFrom||group.dateTo!==snapshot.dateTo)return;
 const targets=group.targets.filter(t=>sameReceiptWorker(t.source,snapshot));
 return targets.length?{...group,targets}:undefined;
}
const defaultInput=(read:ReceiptPayrollRead,target:SimpleTarget)=>(target.draft?.calculation||target.suggestedCalculation)
 ?existingSimpleValues(target.draft,target.suggestedCalculation)
 :simpleTimecardDefaults(target.source,read.defaults,read.context.sources).input;
export function factoryDraftHasDatedRates(target:SimpleTarget|undefined){
 return String((target?.draft?.calculation??target?.suggestedCalculation)?.mode)==='gross-periods';
}
export function factoryReceiptGrossRate(read:ReceiptPayrollRead,target:SimpleTarget){
 if(factoryDraftHasDatedRates(target))return '';
 return defaultInput(read,target).grossRateOverride??simpleSavedGrossRate(target)??'';
}

type Write=(action:'create'|'save',body:Record<string,unknown>)=>Promise<unknown>;
/** Prepare the exact unassigned draft selected by this receipt or canonical month. Never publish or update recurring rates. */
export async function saveFactoryReceiptGrossRate(scope:ReceiptPayrollScope,displayed:ReceiptPayrollRead,fresh:ReceiptPayrollRead,
 workerId:string,grossRate:string,write:Write,newId=()=>crypto.randomUUID()){
 const group=factoryReceiptPayrollGroup(scope,displayed.context);
 const latest=factoryReceiptPayrollGroup(scope,fresh.context);
 const earlier=group?.targets.find(t=>t.source.workerKey===workerId);
 const current=latest?.targets.find(t=>t.source.workerKey===workerId);
 if(!group||!latest||!earlier||!current||displayed.context.membershipId!==fresh.context.membershipId||
  !displayed.context.settings?.enabled||!fresh.context.settings?.enabled||factoryDraftHasDatedRates(earlier)||factoryDraftHasDatedRates(current))return 'conflict';
 const oldDefaults=defaultInput(displayed,earlier),newDefaults=defaultInput(fresh,current);
 if(JSON.stringify(oldDefaults)!==JSON.stringify(newDefaults))return 'conflict';
 const batch=buildSimpleIssuePlan(group,fresh.context,new Map([[workerId,{...oldDefaults,grossRateOverride:grossRate}]]));
 if(!batch)return 'invalid-or-changed';
 const [result]=await issueSimplePlans(batch,(action,body)=>{
  if(action==='issue')throw Error('denied');
  return write(action,body);
 },()=>{throw Error('denied')},newId,'prepare');
 return result?.memberId===workerId&&result.status==='saved'?'saved':result?.status??'uncertain';
}
