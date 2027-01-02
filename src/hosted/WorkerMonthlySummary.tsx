import {Fragment} from 'react';
import {AlertCircle,CalendarDays,Clock3,MessageCircleWarning,LoaderCircle,Wallet} from 'lucide-react';

export function WorkerMonthlySummary({loading,freshness,hoursLabel,hours,earnings,shiftsLabel,shifts,pendingLabel,pending,disputesLabel,disputes}:{
 loading:boolean;freshness?:{updating:boolean;label:string;asOf:string};hoursLabel:string;hours?:string;earnings?:{label:string;value?:string;cachedLabel?:string};
 shiftsLabel:string;shifts?:number;pendingLabel:string;pending?:number;disputesLabel:string;disputes?:number;
}){
 const cards=[
  {label:hoursLabel,value:hours,icon:Clock3,color:'mint'},
  {label:shiftsLabel,value:shifts,icon:CalendarDays,color:'blue'},
  {label:pendingLabel,value:pending,icon:MessageCircleWarning,color:'peach'},
  {label:disputesLabel,value:disputes,icon:AlertCircle,color:'peach'},
 ];
 return <div className={'workflow-stat-grid workflow-stat-grid--four worker-month-summary'+(earnings?' worker-month-summary--earnings':'')} aria-busy={loading||freshness?.updating===true}>
  {cards.map(({label,value,icon:Icon,color},index)=><Fragment key={index}><div className="workflow-stat-card" data-tour-element={index===0?'home-hours':index===1?'home-shifts':undefined}>
   <span className={'stat-icon stat-icon--'+color}><Icon size={18} aria-hidden="true"/></span>
   <span>{label}</span>
   <strong>{loading?'\u2014':value??'\u2014'}</strong>
   {index===0&&freshness&&<div className="worker-month-summary__freshness" role="status" data-updating={freshness.updating}>
    {freshness.updating&&<LoaderCircle className="worker-cache-spinner" size={14} aria-hidden="true"/>}<span>{freshness.label}<small>{freshness.asOf}</small></span>
   </div>}
  </div>{index===1&&earnings&&<div className="worker-earnings-strip" role="status" aria-live="polite" data-tour-element="home-earnings">
   <Wallet size={17} aria-hidden="true"/>
   <span className="worker-earnings-strip__label">{earnings.label}{earnings.cachedLabel&&<small>{earnings.cachedLabel}</small>}</span>
   <strong>{earnings.value!==undefined?'≈ '+earnings.value:'—'}</strong>
  </div>}</Fragment>)}
 </div>;
}
