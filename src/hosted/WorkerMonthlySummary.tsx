import {AlertCircle,CalendarDays,Clock3,MessageCircleWarning} from 'lucide-react';

export function WorkerMonthlySummary({loading,hoursLabel,hours,payLabel,pay,shiftsLabel,shifts,pendingLabel,pending,disputesLabel,disputes}:{
 loading:boolean;hoursLabel:string;hours?:string;payLabel:string;pay?:string;
 shiftsLabel:string;shifts?:number;pendingLabel:string;pending?:number;disputesLabel:string;disputes?:number;
}){
 const cards=[
  {label:hoursLabel,value:hours,icon:Clock3,color:'mint'},
  {label:shiftsLabel,value:shifts,icon:CalendarDays,color:'blue'},
  {label:pendingLabel,value:pending,icon:MessageCircleWarning,color:'peach'},
  {label:disputesLabel,value:disputes,icon:AlertCircle,color:'peach'},
 ];
 return <div className="workflow-stat-grid workflow-stat-grid--four worker-month-summary" aria-busy={loading}>
  {cards.map(({label,value,icon:Icon,color},index)=><div className="workflow-stat-card" key={index}>
   <span className={'stat-icon stat-icon--'+color}><Icon size={18} aria-hidden="true"/></span>
   <span>{label}</span>
   <strong>{loading?'\u2014':value??'\u2014'}</strong>
   {index===0&&!loading&&pay!==undefined&&<small className="worker-month-summary__pay">
    <span className="worker-month-summary__sr">{payLabel}: </span><span aria-hidden="true">≈ </span>{pay}
   </small>}
  </div>)}
 </div>;
}
