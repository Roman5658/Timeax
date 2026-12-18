import {useId} from 'react';
import {minutesLabel} from './timecards';
import {receivedWageWords,receiptWageValues,type ReceiptWageInput} from './received-wage-preview';

const empty={rate:'',deduction:''};
export function ReceivedWagePreviewPanel({workers,inputs,change,locale,busy,sharedRate}:{
 workers:readonly {id:string;name:string;totals:{paidMinutes:number}}[];inputs:ReadonlyMap<string,ReceiptWageInput>;
 change:(id:string,value:ReceiptWageInput)=>void;locale:string;busy:boolean;sharedRate?:true;
}){
 const w=receivedWageWords(locale),titleId=useId(),eligible=workers.filter(x=>x.totals.paidMinutes>0);
 const money=new Intl.NumberFormat(locale,{style:'currency',currency:'PLN'});
 if(!eligible.length)return null;
 return <details className="notice-box">
  <summary>{w[0]}</summary><p id={titleId}>{!sharedRate&&w[1]} {w[8]}</p>
  <div className="monthly-worker-table-wrap">
   <table className="monthly-worker-table" aria-describedby={titleId}><thead><tr>{[w[2],w[3],w[4],w[5],w[6],w[7]].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{eligible.map(person=>{
     const input=inputs.get(person.id)??empty,calc=receiptWageValues(person.totals.paidMinutes,input),badDeduction=!!input.deduction.trim()&&!!calc&&calc.netCents===undefined;
     return <tr key={person.id}><th scope="row">{person.name}</th><td>{minutesLabel(person.totals.paidMinutes)}</td>
      <td>{sharedRate?(calc?money.format(calc.rateCents/100):'—'):<input aria-label={person.name+' · '+w[4]} aria-invalid={!!input.rate.trim()&&!calc} inputMode="decimal" maxLength={10} value={input.rate} disabled={busy} onChange={e=>change(person.id,{...input,rate:e.target.value})}/>}</td>
      <td><input aria-label={person.name+' · '+w[5]} aria-invalid={badDeduction} inputMode="decimal" maxLength={11} value={input.deduction} disabled={busy||sharedRate===true&&!calc} onChange={e=>change(person.id,{...input,deduction:e.target.value})}/>{badDeduction&&<small>{w[9]}</small>}</td>
      <td>{calc?money.format(calc.grossCents/100):'—'}</td><td>{calc?.netCents===undefined?'—':money.format(calc.netCents/100)}</td></tr>
    })}</tbody>
   </table>
  </div>
 </details>;
}
