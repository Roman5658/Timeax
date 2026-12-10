import {getDraftRatePeriodCopy,shiftRateDay,type DraftRateWindow} from './draft-rate-period-editor';
import type {DraftRateRange} from './draft-rate-overrides';

export function PayslipDatedRateFields({ranges,window,language,locked,valid,onChange}:{ranges:DraftRateRange[];window:DraftRateWindow;language:string;locked:boolean;valid:boolean;onChange:(ranges:DraftRateRange[])=>void}){
 const c=getDraftRatePeriodCopy(language);
 const firstOverride=shiftRateDay(window.from,1)!;
 const locale=new Intl.DateTimeFormat(language,{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
 const dateLabel=(date:string)=>locale.format(new Date(date+'T00:00:00Z'));
 const setField=(index:number,field:Partial<DraftRateRange>)=>onChange(ranges.map((range,i)=>i===index?{...range,...field}:range));
 const hasAvailableDay=Array.from({length:Number(window.to.slice(-2))-1},(_,i)=>shiftRateDay(window.from,i+1)!).some(day=>
  !ranges.some(range=>range.from<=day&&range.to>=day));
 return <section className="payslip-dated-rates" aria-label={c.label}>
  {!!ranges.length&&<p className="muted-copy">{c.hint}</p>}
  {ranges.map((range,index)=><fieldset className="payslip-rate-period" key={index}>
    <legend>{c.period} {index+1}</legend>
    <label className="field-label">{c.start}<input type="date" min={firstOverride} max={range.to||window.to} required disabled={locked} value={range.from}
     onChange={event=>setField(index,{from:event.target.value})}/></label>
    <label className="field-label">{c.end}<input type="date" min={range.from||firstOverride} max={window.to} required disabled={locked} value={range.to}
     onChange={event=>setField(index,{to:event.target.value})}/></label>
    <label className="field-label">{c.rate}<input inputMode="decimal" maxLength={10} required disabled={locked} value={range.rate} onChange={event=>setField(index,{rate:event.target.value})}/></label>
    <button type="button" className="button button--outline button--small" disabled={locked} onClick={()=>onChange(ranges.filter((_,i)=>i!==index))}>{c.remove}</button>
   </fieldset>)}
  {!!ranges.length&&!valid&&<p role="status">{c.pending}</p>}
  <div className="form-actions">
   <button type="button" className="button button--outline" disabled={locked||!hasAvailableDay||ranges.length>0&&!valid}
    onClick={()=>onChange([...ranges,{from:'',to:'',rate:''}])}>+ {ranges.length?c.add:c.enable}</button>
   {!!ranges.length&&<small>{c.baseThrough} {dateLabel(window.from)} – {dateLabel(window.to)}</small>}
  </div>
 </section>;
}
