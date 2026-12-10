import type {PaySource,RateLine} from './payslips.ts';

export type DatedGrossRate={effectiveOn:string;cents:number};
export const MAX_DATED_GROSS_RATES=31;
const uuid=(d:unknown):d is string=>typeof d==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(d);
const validDay=(v:unknown):v is string=>typeof v==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function validFactoryRatePeriods(v:unknown):v is DatedGrossRate[]{
 return Array.isArray(v)&&v.length>=1&&v.length<=MAX_DATED_GROSS_RATES&&v.every((p,i)=>
  p!==null&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===2&&validDay(p.effectiveOn)&&
  Number.isSafeInteger(p.cents)&&p.cents>=1&&p.cents<=1000000&&
  (i===0||v[i-1].effectiveOn<p.effectiveOn));
}
export function factoryDatedRateSnapshot(source:PaySource,periods:unknown):RateLine[]|undefined{
 const first=source.dateFrom,last=source.dateTo;
 if(source.kind!=='factory'||source.factoryMonthly!==true||!validDay(first)||!validDay(last)||first.slice(-2)!=='01'||
  new Date(Date.UTC(+first.slice(0,4),+first.slice(5,7),0)).toISOString().slice(0,10)!==last||
  !validFactoryRatePeriods(periods)||periods[0].effectiveOn!==first||periods.at(-1)!.effectiveOn>last||
  !Array.isArray(source.rows)||source.rows.length===0||!Number.isSafeInteger(source.paidMinutes)||source.paidMinutes<1||source.paidMinutes>527040)return;
 const ids=new Set<string>(),snapshot:RateLine[]=[];let total=0;
 for(const r of source.rows){
  const day=r.data?.localDate,minutes=r.data?.paidMinutes;
  if(!uuid(r.id)||ids.has(r.id)||r.membershipId!==source.workerKey||!validDay(day)||day<first||day>last||
    !Number.isSafeInteger(minutes)||minutes<1)return;
  ids.add(r.id);total+=minutes;
  const rate=periods.filter(p=>p.effectiveOn<=day).at(-1);
  if(!rate)return;
  snapshot.push({shiftId:r.id,date:day,minutes,rateId:null,basis:'gross',cents:rate.cents,effectiveOn:rate.effectiveOn,scope:'draft-period'});
 }
 if(total!==source.paidMinutes)return;
 return snapshot.sort((a,b)=>a.date.localeCompare(b.date)||a.shiftId.localeCompare(b.shiftId));
}
export function factoryDatedGross(minutes:number,rates:readonly RateLine[],periods:unknown){
 if(!validFactoryRatePeriods(periods)||!Array.isArray(rates)||rates.length===0||!Number.isSafeInteger(minutes)||minutes<1||minutes>527040)return;
 const ids=new Set<string>();let total=0,weighted=0;
 for(const r of rates){
  if(!r||!uuid(r.shiftId)||ids.has(r.shiftId)||!validDay(r.date)||!Number.isSafeInteger(r.minutes)||r.minutes<1||
   r.rateId!==null||r.scope!=='draft-period'||r.basis!=='gross')return;
  const rate=periods.filter(p=>p.effectiveOn<=r.date).at(-1);
  if(!rate||r.effectiveOn!==rate.effectiveOn||r.cents!==rate.cents)return;
  ids.add(r.shiftId);total+=r.minutes;weighted+=r.minutes*r.cents;
 }
 if(total!==minutes||!Number.isSafeInteger(weighted))return;
 return Math.floor((weighted+30)/60);
}
export function matchesFactoryDatedSnapshot(actual:unknown,expected:RateLine[]){
 if(!Array.isArray(actual)||actual.length!==expected.length)return false;
 const rows=new Map(expected.map(x=>[x.shiftId,x]));
 for(const r of actual){
  const e=rows.get(r?.shiftId);
  if(!e||Object.keys(e).some(key=>e[key as keyof RateLine]!==r[key]))return false;
  rows.delete(e.shiftId);
 }
 return rows.size===0;
}
