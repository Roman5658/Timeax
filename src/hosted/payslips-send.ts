import {factoryDatedRateSnapshot,validFactoryRatePeriods} from './factory-dated-payroll.ts';
import {factoryIssueErrors,type FactoryIssueError} from './payslip-issue-copy.ts';
import type {PayCalculation,PayContext,PayDraft,PayPublication,PaySource,PayValues,RateLine} from './payslips.ts';
import type {PayEstimateSetting} from './pay-estimate-settings.ts';
import {applicableEstimate} from './worker-pay-estimate-form.ts';
import {calculateDisplayedPay,completeRateSnapshot,payslipCents} from './payroll-simple.ts';

export const MAX_SIMPLE_PAYSLIPS=200;
export const SIMPLE_PAY_NOTE='Rozliczenie według zapisanego czasu i stawek.';
type DeductionInput={name:string;amount:string};
export type SimplePayInput={deductions:DeductionInput[];grossRateOverride?:string;datedGrossRates?:{from:string;rate:string}[]};
export const blankSimplePay=():SimplePayInput=>({deductions:[{name:'',amount:''}]});
/** The timecard stores recurring worker terms by effective month. A monthly deduction
 * may be copied only onto a single monthly source for that worker. */
export function simpleTimecardDefaults(source:PaySource,settings:readonly PayEstimateSetting[],sources:readonly PaySource[]){
 const months=[...new Set(source.rows.map(r=>r.data.localDate.slice(0,7)))];
 const terms=months.map(month=>applicableEstimate(settings,source.workerKey,month));
 const first=terms[0];
 const rate=first&&terms.every(r=>r?.basis===first.basis&&r.rateCents===first.rateCents)?first:undefined;
 const month=source.dateFrom.slice(0,7), end=new Date(source.dateFrom+'T00:00:00Z');
 end.setUTCMonth(end.getUTCMonth()+1,0);
 const monthEnd=Number.isFinite(end.valueOf())?end.toISOString().slice(0,10):'';
 const uniqueMonth=!!monthEnd&&source.dateTo.slice(0,7)===month&&months.length===1&&months[0]===month&&
  sources.filter(s=>s.agencyId===source.agencyId&&s.workerKey===source.workerKey&&s.dateFrom<=monthEnd&&month+'-01'<=s.dateTo).length===1;
 const gross=rate?.basis==='gross';
 const skippedDeductions=terms.some(t=>!!t?.deductions.length)&&(!gross||!uniqueMonth);
 const deductions=gross&&uniqueMonth&&rate.deductions.length
  ?rate.deductions.map(x=>({name:x.name,amount:(x.cents/100).toFixed(2)})):blankSimplePay().deductions;
 return {rate,skippedDeductions,input:{deductions,...(gross&&{grossRateOverride:(rate.rateCents/100).toFixed(2)})}};
}
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
const date=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x));

export function simplePayValues(target:SimpleTarget,input:SimplePayInput){
 const dated=input.datedGrossRates!==undefined;
 const explicit=!dated&&input.grossRateOverride!==undefined;
 const cents=explicit?payslipCents(input.grossRateOverride!):undefined;
 const periods=input.datedGrossRates?.map(r=>({effectiveOn:r.from,cents:payslipCents(r.rate)}));
 const datedSnapshot=dated?factoryDatedRateSnapshot(target.source,periods):undefined;
 if(input.deductions.length>20||(dated?!datedSnapshot:explicit?(cents===undefined||cents<=0||cents>1000000):!target.rates))return;
 const deductions=[];
 for(const item of input.deductions){
  const n=item.name.trim(),a=item.amount.trim();
  if(!n&&!a)continue;
  const cents=payslipCents(a);
  if(n.length<2||n.length>80||/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(n)||cents===undefined||cents<=0)return;
  deductions.push({name:n,cents});
 }
 const values:PayValues={mode:dated?'gross-periods':explicit?'gross-rate':'saved-rates',amountCents:cents??null,knownNetCents:null,deductions,note:SIMPLE_PAY_NOTE,
  ...(dated&&validFactoryRatePeriods(periods)?{ratePeriods:periods}:{})};
 const rateSnapshot=dated?datedSnapshot!:explicit?[]:target.rates??[];
 const result=calculateDisplayedPay(target.source.paidMinutes,rateSnapshot,values);
 return result&&result.grossCents>0?{values,rateSnapshot,...result}:undefined;
}

const rowFingerprint=(s:PaySource)=>{
 if(!Array.isArray(s.rows)||!s.rows.length)return;
 const seen=new Set<string>();let minutes=0;const rows=[];
 for(const r of s.rows){
  if(!uuid(r.id)||seen.has(r.id)||r.membershipId!==s.workerKey||!Number.isSafeInteger(r.revision)||r.revision<1||
   !r.data||!Number.isSafeInteger(r.data.paidMinutes)||r.data.paidMinutes<=0||!date(r.data.localDate))return;
  seen.add(r.id);minutes+=r.data.paidMinutes;
  rows.push([r.id,r.revision,r.data.localDate,r.data.paidMinutes,r.data.startAt,r.data.endAt]);
 }
 if(minutes!==s.paidMinutes||minutes>527040)return;
 return JSON.stringify(rows.sort(([a],[b])=>String(a).localeCompare(String(b))));
};
const groupKey=(s:PaySource)=>JSON.stringify([s.agencyId,s.kind,s.sourceId,s.factoryMonthly===true?'monthly':s.siteId,s.dateFrom,s.dateTo]);
const documentScope=(s:PaySource)=>JSON.stringify([groupKey(s),s.workerKey]);
function sameSource(a:PaySource,b:PaySource){
 if(!a||!b||documentScope(a)!==documentScope(b)||a.siteId!==b.siteId||JSON.stringify(a.receiptIds??[])!==JSON.stringify(b.receiptIds??[])||a.paidMinutes!==b.paidMinutes)return false;
 const f=rowFingerprint(a);
 return f!==undefined&&f===rowFingerprint(b);
}
function rateFingerprint(rates:RateLine[]|undefined){
 return rates?.map(r=>JSON.stringify([r.shiftId,r.date,r.minutes,r.rateId,r.basis,r.cents,r.effectiveOn,r.scope])).sort().join('|');
}
function sourceRates(source:PaySource,rates:RateLine[]|undefined){
 if(!rates||!completeRateSnapshot(source.paidMinutes,rates)||rates.some(r=>r.basis!=='gross'||!uuid(r.rateId)||!date(r.effectiveOn)||r.effectiveOn>r.date||
  !['individual','group'].includes(r.scope)))return;
 const own=new Map(source.rows.map(row=>[row.id,row]));
 if(rates.length!==own.size||new Set(rates.map(r=>r.shiftId)).size!==own.size||rates.some(r=>{
  const row=own.get(r.shiftId);return !row||r.date!==row.data.localDate||r.minutes!==row.data.paidMinutes;
 }))return;
 return rates;
}
function unambiguousLatest<T extends {effective_on:string}>(values:T[]){
 const sorted=values.sort((a,b)=>b.effective_on.localeCompare(a.effective_on));
 return sorted[0]&&sorted[0].effective_on!==sorted[1]?.effective_on?sorted[0]:undefined;
}
// Mirrors canonical payroll_rate_snapshot only for display/planning. The exact server
// snapshot from create/save is compared before any issue, including all rate IDs.
function currentRatePreview(context:PayContext,source:PaySource){
 const rateFor=(localDate:string)=>{
  const memberId=source.workerKey, eligible=context.rates.filter(r=>date(r.effective_on)&&r.effective_on<=localDate);
  const own=eligible.filter(r=>r.member_id===memberId&&r.group_id===null);
  if(own.length)return unambiguousLatest(own);
  const group=unambiguousLatest(context.groupAssignments.filter(a=>a.member_id===memberId&&date(a.effective_on)&&a.effective_on<=localDate));
  return group&&unambiguousLatest(eligible.filter(r=>r.member_id===null&&r.group_id===group.group_id));
 };
 const rows:RateLine[]=source.rows.map(row=>{
  const rate=rateFor(row.data.localDate);
  return {shiftId:row.id,date:row.data.localDate,minutes:row.data.paidMinutes,rateId:rate?.id??null,
   basis:rate?.basis==='gross'||rate?.basis==='net'?rate.basis:null,cents:rate?.cents??null,effectiveOn:rate?.effective_on??null,
   scope:rate?.member_id?'individual':'group'};
 });
 return sourceRates(source,rows);
}
export type SimpleTarget={source:PaySource;draft?:PayDraft;rates?:RateLine[];suggestedCalculation?:PayCalculation};
export function simpleSavedGrossRate(target:SimpleTarget){
 const rates=target.rates;
 if(!rates?.length||rates[0].cents===null||rates.some(r=>r.cents!==rates[0].cents))return undefined;
 return (rates[0].cents/100).toFixed(2);
}
export type SimpleSourceGroup={key:string;sourceId:string;factoryMonthly?:boolean;kind:PaySource['kind'];siteName:string;siteId:string;dateFrom:string;dateTo:string;targets:SimpleTarget[]};
export function simpleSourceGroups(context:PayContext,retainSent=false):SimpleSourceGroup[]{
 if(context.role!=='agency_admin')return [];
 const groups=new Map<string,SimpleSourceGroup>(),duplicates=new Set<string>(),seen=new Set<string>();
 const published=context.published.map(p=>p.document.source);
 const issuedKeys=context.staffPublicationArchive===true?new Set(context.issuedSources?.map(s=>s.kind+':'+s.sourceId+':'+s.workerKey)):undefined;
 for(const source of context.sources){
  if(source.agencyId!==context.organizationId||!uuid(source.sourceId)||!uuid(source.siteId)||!uuid(source.workerKey)||
   !['internal','factory'].includes(source.kind)||!date(source.dateFrom)||!date(source.dateTo)||source.dateFrom>source.dateTo||!rowFingerprint(source))continue;
  const key=groupKey(source),personal=documentScope(source);
  if(seen.has(personal)){duplicates.add(key);continue}
  seen.add(personal);
  if(issuedKeys?issuedKeys.has(source.kind+':'+source.sourceId+':'+source.workerKey):
    published.some(issued=>issued.agencyId===source.agencyId&&issued.workerKey===source.workerKey&&(source.factoryMonthly===true?issued.kind==='factory':issued.siteId===source.siteId)&&issued.dateFrom<=source.dateTo&&source.dateFrom<=issued.dateTo)){
   if(retainSent&&!groups.has(key))groups.set(key,{key,sourceId:source.sourceId,kind:source.kind,siteName:source.siteName,factoryMonthly:source.factoryMonthly===true,siteId:source.siteId,dateFrom:source.dateFrom,dateTo:source.dateTo,targets:[]});
   continue;
  }
  const drafts=context.drafts.filter(d=>d.kind===source.kind&&d.source_id===source.sourceId&&d.member_id===source.workerKey);
  if(drafts.length>1)continue;
  const latestDraft=drafts[0];
  const matches=latestDraft&&sameSource(latestDraft.source,source);
  if(latestDraft&&(latestDraft.assignee_id!==null||!matches&&source.factoryMonthly!==true||
     (latestDraft.calculation!==null&&(!['saved-rates','gross-rate','gross-periods'].includes(latestDraft.calculation.mode)||latestDraft.calculation.note!==SIMPLE_PAY_NOTE))))continue;
  const draft=matches?latestDraft:undefined;
  const legacy=source.factoryMonthly===true?context.drafts.filter(d=>d.kind==='factory'&&d.agency_id===source.agencyId&&d.member_id===source.workerKey&&d.assignee_id===null&&source.receiptIds?.includes(d.source_id))
    .flatMap(d=>d.calculation?.note===SIMPLE_PAY_NOTE&&['saved-rates','gross-rate'].includes(d.calculation.mode)?[d.calculation]:[]):[];
  const settingKey=(c:PayCalculation)=>JSON.stringify([c.mode,c.amountCents,c.ratePeriods,c.deductions]);
  const suggestedCalculation=source.factoryMonthly===true?(latestDraft?.calculation??latestDraft?.prior_monthly_calculation??(legacy[0]&&legacy.every(d=>settingKey(d)===settingKey(legacy[0]))?legacy[0]:undefined)):undefined;
  const group=groups.get(key)??{key,sourceId:source.sourceId,kind:source.kind,siteName:source.siteName,factoryMonthly:source.factoryMonthly===true,siteId:source.siteId,dateFrom:source.dateFrom,dateTo:source.dateTo,targets:[]};
  const rates=draft?sourceRates(source,draft.rate_snapshot):currentRatePreview(context,source);
  group.targets.push({source,draft,rates,suggestedCalculation:suggestedCalculation??undefined});groups.set(key,group);
 }
 return [...groups.values()].filter(g=>!duplicates.has(g.key)).sort((a,b)=>b.dateTo.localeCompare(a.dateTo));
}
/** A direct timecard link must never fall back to another period or an ambiguous source. */
export function scopeSimplePayslipGroups(groups:SimpleSourceGroup[],requestedId:string|null){
 if(requestedId===null)return groups;
 const exact=groups.filter(group=>group.sourceId===requestedId);
 return exact.length===1?exact:[];
}
export const existingSimpleValues=(draft:PayDraft|undefined, fallback?:PayCalculation):SimplePayInput=>{
 const c=draft?.calculation??fallback;
 return c&&['saved-rates','gross-rate','gross-periods'].includes(c.mode)&&c.note===SIMPLE_PAY_NOTE?
 {...(c.mode==='gross-rate'&&c.amountCents!==null&&{grossRateOverride:(c.amountCents/100).toFixed(2)}),
  ...(c.mode==='gross-periods'&&validFactoryRatePeriods(c.ratePeriods)&&{datedGrossRates:c.ratePeriods.map(r=>({from:r.effectiveOn,rate:(r.cents/100).toFixed(2)}))}),deductions:c.deductions.length?c.deductions.map(d=>({name:d.name,amount:(d.cents/100).toFixed(2)})):[{name:'',amount:''}]}:blankSimplePay();
};

type PlanEntry={target:SimpleTarget;pay:NonNullable<ReturnType<typeof simplePayValues>>};
export function buildSimpleIssuePlan(displayed:SimpleSourceGroup,fresh:PayContext,inputs:ReadonlyMap<string,SimplePayInput>):PlanEntry[]|undefined{
 if(!fresh.settings?.enabled||inputs.size<1||inputs.size>MAX_SIMPLE_PAYSLIPS)return;
 const latest=simpleSourceGroups(fresh).find(g=>g.key===displayed.key);
 if(!latest)return;
 const plan:PlanEntry[]=[];
 for(const [memberId,input] of inputs){
  const target=latest.targets.find(x=>x.source.workerKey===memberId),previous=displayed.targets.find(x=>x.source.workerKey===memberId),pay=target&&simplePayValues(target,input);
  if(!target||!previous||!pay||!sameSource(target.source,previous.source)||pay.values.mode==='saved-rates'&&rateFingerprint(target.rates)!==rateFingerprint(previous.rates)||
   target.draft?.id!==previous.draft?.id||target.draft?.revision!==previous.draft?.revision||
   target.draft?.source_sha256!==previous.draft?.source_sha256)return;
  plan.push({target,pay});
 }
 return plan;
}
function draftMatches(d:PayDraft,target:SimpleTarget,pay:PlanEntry['pay']){
 return d&&uuid(d.id)&&d.agency_id===target.source.agencyId&&d.member_id===target.source.workerKey&&d.source_id===target.source.sourceId&&
  d.kind===target.source.kind&&d.assignee_id===null&&sameSource(d.source,target.source)&&typeof d.source_sha256==='string'&&
  d.source_sha256.length>0&&Array.isArray(d.rate_snapshot)&&
  (pay.values.mode!=='saved-rates'||rateFingerprint(sourceRates(target.source,d.rate_snapshot))===rateFingerprint(target.rates))&&Number.isSafeInteger(d.revision)&&d.revision>=1;
}
const valuesMatch=(c:PayCalculation|null|undefined,pay:PlanEntry['pay'],target:SimpleTarget)=>
 !!c&&c.method==='actual-canonical-v1'&&c.currency==='PLN'&&c.mode===pay.values.mode&&c.amountCents===pay.values.amountCents&&
 c.note===pay.values.note&&c.knownNetCents===null&&
 (pay.values.mode!=='gross-periods'||validFactoryRatePeriods(c.ratePeriods)&&validFactoryRatePeriods(pay.values.ratePeriods)&&
  c.ratePeriods.length===pay.values.ratePeriods.length&&c.ratePeriods.every((r,i)=>r.effectiveOn===pay.values.ratePeriods![i].effectiveOn&&r.cents===pay.values.ratePeriods![i].cents))&&c.paidMinutes===target.source.paidMinutes&&rateFingerprint(c.rateSnapshot)===rateFingerprint(pay.rateSnapshot)&&c.grossCents===pay.grossCents&&c.netCents===pay.netCents&&
 c.deductionCents===pay.deductionCents&&Array.isArray(c.deductions)&&c.deductions.length===pay.values.deductions.length&&
 c.deductions.every((d,i)=>d.name===pay.values.deductions[i].name&&d.cents===pay.values.deductions[i].cents);
type Outcome='saved'|'issued'|'conflict'|'invalid'|'denied'|'uncertain'|'notAttempted';
type FactoryIssueReason='future-shift'|FactoryIssueError;
export type SimpleIssueResult={memberId:string;status:Outcome;reason?:FactoryIssueReason;readyAt?:number};
export function futureFactoryShiftEnd(source:PaySource,now=Date.now()){
 if(source.kind!=='factory'||!source.factoryMonthly)return undefined;
 let latest=now;
 for(const row of source.rows){
  const end=Date.parse(row.data.endAt);
  if(end>latest)latest=end;
 }
 return latest>now?latest:undefined;
}
type Call=(action:'create'|'save'|'issue',body:Record<string,unknown>)=>Promise<unknown>;
export async function issueSimplePlans(plans:readonly PlanEntry[],call:Call,parseIssued:(x:unknown)=>PayPublication,
 newId=()=>crypto.randomUUID(),phase:'prepare'|'publish'|'both'='both'):Promise<SimpleIssueResult[]>{
 const results:SimpleIssueResult[]=[];let stop=false;
 for(const {target,pay} of plans){
  const source=target.source,memberId=source.workerKey;
  if(stop){results.push({memberId,status:'notAttempted'});continue}
  try{
   if(phase==='publish'&&(!target.draft||!valuesMatch(target.draft.calculation,pay,target)))throw Error('conflict');
   let d=target.draft??await call('create',{operationId:newId(),kind:source.kind,sourceId:source.sourceId,memberId}) as PayDraft;
   if(!draftMatches(d,target,pay))throw Error('uncertain');
   if(!target.draft&&d.calculation!==null)throw Error('conflict');
   if(!valuesMatch(d.calculation,pay,target)){
    const saved=await call('save',{operationId:newId(),id:d.id,revision:d.revision,values:pay.values}) as PayDraft;
    if(!draftMatches(saved,target,pay)||saved.id!==d.id||saved.revision!==d.revision+1||saved.source_sha256!==d.source_sha256||!valuesMatch(saved.calculation,pay,target))throw Error('uncertain');
    d=saved;
   }
   if(phase==='prepare'){results.push({memberId,status:'saved'});continue}
   const readyAt=futureFactoryShiftEnd(source);
   if(readyAt!==undefined){results.push({memberId,status:'conflict',reason:'future-shift',readyAt});continue}
   const issued=parseIssued(await call('issue',{operationId:newId(),id:d.id,revision:d.revision,confirmed:true}));
   if(issued.id!==d.id||issued.document.sourceSha256!==d.source_sha256||!sameSource(issued.document.source,source)||
      !valuesMatch(issued.document.calculation,pay,target))throw Error('uncertain');
   results.push({memberId,status:'issued'});
  }catch(e){
   const err=e instanceof Error?e.message:'';
   const status=err==='conflict'?'conflict':err==='invalid'?'invalid':err==='login'||err==='denied'?'denied':'uncertain';
   const reason=factoryIssueErrors.find(value=>value===err);
   results.push(reason?{memberId,status:'conflict',reason}:{memberId,status});stop=status==='uncertain'||status==='denied';
  }
 }
 return results;
}
