export function WorkerMonthlySummary({loading,hoursLabel,hours,payLabel,pay}:{
 loading:boolean;hoursLabel:string;hours?:string;payLabel:string;pay?:string;
}){
 return <dl className="worker-month-summary" aria-busy={loading}>
  <div><dt>{hoursLabel}</dt><dd>{loading?'—':hours??'—'}</dd></div>
  <div><dt>{payLabel}</dt><dd>{loading?'—':pay??'—'}</dd></div>
 </dl>;
}
