import {useId,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {RightDrawer} from '../modules/workflows/components/RightDrawer';
import {elapsedShiftMinutes} from '../modules/workflows/domain/zoned-time';
import {minutesLabel,timecardCall} from './timecards';
import type {CalendarShift} from './worker-calendar-data';

const words={
 en:{edit:'Edit hours',pending:'Under review',closed:'This shift is in a closed period. Contact your agency to correct it.',failed:'Could not save your correction. Refresh the shift and try again.',kept:'Until approval, the previously recorded hours still count.'},
 pl:{edit:'Zmień godziny',pending:'Do weryfikacji',closed:'Okres jest zamknięty. Skontaktuj się z agencją, aby skorygować zmianę.',failed:'Nie udało się zapisać korekty. Odśwież zmianę i spróbuj ponownie.',kept:'Do zatwierdzenia nadal liczą się poprzednio zapisane godziny.'},
 ru:{edit:'Изменить часы',pending:'На проверке',closed:'Период закрыт. Чтобы исправить смену, обратись в агентство.',failed:'Не удалось сохранить исправление. Обнови смену и попробуй снова.',kept:'До подтверждения учитываются ранее записанные часы.'},
 uk:{edit:'Змінити години',pending:'На перевірці',closed:'Період закрито. Щоб виправити зміну, звернися до агенції.',failed:'Не вдалося зберегти виправлення. Онови зміну та спробуй ще раз.',kept:'До підтвердження враховуються раніше записані години.'},
};
export function workerEditCopy(language?:string){return words[(language??'en').split('-')[0] as keyof typeof words]??words.en}
export function WorkerShiftEdit({row,organizationId,onClose}:{row:CalendarShift;organizationId:string;onClose:()=>void}){
 const {t,i18n}=useTranslation(),c=workerEditCopy(i18n.resolvedLanguage),heading=useId();
 const {localDate,breakStatus,breakMinutes,breakTreatment,comment}=row.data;
 const [start,S]=useState(row.data.startTime),[end,E]=useState(row.data.endTime),[issue,I]=useState(''),[busy,B]=useState(false);
 const hold=useRef(false),operation=useRef(crypto.randomUUID());
 const gross=elapsedShiftMinutes(localDate,start,end,'Europe/Warsaw'),paid=gross-(breakTreatment==='unpaid'?breakMinutes:0);
 const valid=start!==end&&Number.isInteger(gross)&&gross<=1440&&gross>breakMinutes&&(start!==row.data.startTime||end!==row.data.endTime);
 function change(apply:()=>void){apply();operation.current=crypto.randomUUID();I('')}
 return <RightDrawer title={c.edit} eyebrow={row.site} titleId={heading} onClose={onClose} busy={busy}>{close=>
  <form className="workflow-form worker-quick-entry-form" aria-busy={busy} onSubmit={async e=>{
   e.preventDefault();if(!valid||hold.current)return;hold.current=true;B(true);I('');
   try{
    const reply=await timecardCall(organizationId,'worker-correct',{operationId:operation.current,id:row.id,revision:row.revision,
     worksiteId:row.worksiteId,localDate,startTime:start,endTime:end,breakStatus,breakMinutes,breakTreatment,comment}) as {id?:string;targetShiftId?:string;revision?:number;saved?:boolean;state?:string};
    if(!(reply.state==='pending'&&reply.targetShiftId===row.id)&&(reply.id!==row.id||reply.saved!==true||reply.revision!==row.revision!+1))throw Error('uncertain');
    window.dispatchEvent(new Event('timeax-timecards-changed'));onClose();
   }catch(error){I(error instanceof Error&&error.message==='period-closed'?c.closed:c.failed)}
   finally{hold.current=false;B(false)}
  }}>
   <p className="field-label--wide">{localDate} · {row.data.startTime}–{row.data.endTime}</p>
   <label className="field-label">{t('workflow.fields.start')}<input type="time" required value={start} disabled={busy} onChange={e=>change(()=>S(e.target.value))}/></label>
   <label className="field-label">{t('workflow.fields.end')}<input type="time" required value={end} disabled={busy} onChange={e=>change(()=>E(e.target.value))}/></label>
   <p className="field-label--wide">{t('workflow.fields.paid')}: {valid?minutesLabel(paid):'−'}</p>
   {issue&&<p role="alert" className="notice-box field-label--wide">{issue}</p>}
   <div className="form-actions field-label--wide">
    <button type="submit" className="button button--primary" disabled={!valid||busy}>{t('common.save')}</button>
    <button type="button" className="button button--quiet" onClick={close} disabled={busy}>{t('common.cancel')}</button>
   </div>
  </form>}</RightDrawer>
}
