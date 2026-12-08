import {useTranslation} from 'react-i18next';
import type {WorkerBreak,WorkerBreakMode} from './worker-break';

export function WorkerBreakFields({value,onChange,max=1440,disabled=false,template=false}:{
 value:WorkerBreak;onChange:(value:WorkerBreak)=>void;max?:number;disabled?:boolean;template?:boolean;
}){
 const {t}=useTranslation(),tx=(key:string)=>t('workflow.breakReport.'+key);
 return <fieldset className="break-entry-fieldset field-label--wide" disabled={disabled}>
  <legend>{template?tx('templateType'):t('timecards.break')}</legend>
  <div className="workflow-form">
   <label className="field-label field-label--wide">
    <select aria-label={template?tx('templateType'):t('timecards.break')} value={value.mode} onChange={event=>{
     const mode=event.target.value as WorkerBreakMode;
     onChange({mode,minutes:mode==='none'?0:value.minutes});
    }}>
     <option value="none">{tx('none')}</option>
     <option value="paid">{tx('paidChoice')}</option>
     <option value="unpaid">{tx('unpaidChoice')}</option>
    </select>
   </label>
   {value.mode!=='none'&&<label className="field-label field-label--wide">
    <span>{tx(value.mode==='unpaid'?'minutesToDeduct':'durationMinutes')}</span>
    <input type="number" min={value.mode==='unpaid'?1:0} max={Math.max(0,max)} step={1} required={value.mode==='unpaid'}
     value={value.minutes||''} onChange={event=>onChange({...value,minutes:event.target.value===''?0:event.target.valueAsNumber})}/>
   </label>}
  </div>
 </fieldset>;
}

