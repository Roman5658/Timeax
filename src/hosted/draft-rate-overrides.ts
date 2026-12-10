export type DraftRateOverride={from:string;to:string;rate:string};
export type DraftRateEntry={from:string;rate:string};
type Window={first:string;last:string};

function calendarDay(day:unknown):day is string{
 return typeof day==='string'&&/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day+'T00:00:00Z').toISOString().slice(0,10)===day;
}
function shift(day:string,steps:number){const value=new Date(day+'T00:00:00Z');value.setUTCDate(value.getUTCDate()+steps);return value.toISOString().slice(0,10)}
function windowValid(w:Window){return !!w&&calendarDay(w.first)&&calendarDay(w.last)&&w.first===w.last.slice(0,7)+'-01'&&shift(w.last,1).slice(0,7)!==w.first.slice(0,7)}
function rateNumber(rate:unknown){
 if(typeof rate!=='string')return;
 const match=/^(\d{1,5})(?:[.,](\d{1,2}))?$/.exec(rate.trim());
 if(!match)return;
 const cents=Number(match[1])*100+Number((match[2]??'').padEnd(2,'0'));
 return cents>0&&cents<=1000000?cents:undefined;
}
const show=(n:number)=>(n/100).toFixed(2);

/** The base applies from the first of the month. Override range endpoints are inclusive. */
export function effectiveDatesFromDraftOverrides(window:Window,base:string,ranges:readonly DraftRateOverride[]):DraftRateEntry[]|undefined{
 const cents=rateNumber(base);
 if(cents===undefined||!windowValid(window)||ranges.length>30)return;
 const changes=new Map([[window.first,cents]]);
 const sorted=[...ranges];
 if(sorted.some(x=>!x||!calendarDay(x.from)||!calendarDay(x.to)||x.from<=window.first||x.from>x.to||x.to>window.last||rateNumber(x.rate)===undefined))return;
 sorted.sort((a,b)=>a.from.localeCompare(b.from));
 for(let i=0;i<sorted.length;i++){
  const item=sorted[i],next=sorted[i+1];
  if(next&&next.from<=item.to)return;
  changes.set(item.from,rateNumber(item.rate)!);
  if(item.to<window.last){
   const after=shift(item.to,1);
   if(!next||next.from!==after)changes.set(after,cents);
  }
 }
 const result:DraftRateEntry[]=[];
 let preceding:number|undefined;
 for(const [from,rate] of [...changes].sort(([a],[b])=>a.localeCompare(b))){
  if(rate!==preceding)result.push({from,rate:show(rate)});
  preceding=rate;
 }
 return result;
}
export function draftOverridesFromEffectiveDates(window:Window,entries:readonly DraftRateEntry[]):{base:string;ranges:DraftRateOverride[]}|undefined{
 if(!windowValid(window)||entries.length<1||entries.length>31||entries[0]?.from!==window.first)return;
 if(entries.some((x,i)=>!x||!calendarDay(x.from)||x.from<window.first||x.from>window.last||i>0&&x.from<=entries[i-1].from||rateNumber(x.rate)===undefined))return;
 const base=rateNumber(entries[0].rate)!;
 const ranges:DraftRateOverride[]=[];
 for(let i=1;i<entries.length;i++){
  const entry=entries[i],cents=rateNumber(entry.rate)!;
  if(cents!==base){
   const end=entries[i+1]?shift(entries[i+1].from,-1):window.last;
   const last=ranges.at(-1),rate=show(cents);
   if(last?.rate===rate&&shift(last.to,1)===entry.from)last.to=end;
   else ranges.push({from:entry.from,to:end,rate});
  }
 }
 return {base:show(base),ranges};
}

export type DraftRateRange=DraftRateOverride;
export function draftRateMonthDays(month:string):Window|undefined{
 if(!/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(month))return;
 const [year,index]=month.split('-').map(Number);
 return {first:month+'-01',last:new Date(Date.UTC(year,index,0)).toISOString().slice(0,10)};
}
export function datedRatesFromRanges(month:string,base:string,ranges:readonly DraftRateRange[]){
 const window=draftRateMonthDays(month);
 return window?effectiveDatesFromDraftOverrides(window,base,ranges):undefined;
}
export function rangesFromDatedRates(month:string,entries:readonly DraftRateEntry[]){
 const window=draftRateMonthDays(month),value=window?draftOverridesFromEffectiveDates(window,entries):undefined;
 return value?{baseRate:value.base,ranges:value.ranges}:undefined;
}

