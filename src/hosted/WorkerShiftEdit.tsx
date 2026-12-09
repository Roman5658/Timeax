import {useId,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {RightDrawer} from '../modules/workflows/components/RightDrawer';
import {elapsedShiftMinutes} from '../modules/workflows/domain/zoned-time';
import {minutesLabel,timecardCall} from './timecards';
import type {CalendarShift} from './worker-calendar-data';
import {factoryHoursCall} from './factory-timecards';
import {connectedShiftIssue,connectedShiftStillRunning} from './connected-shift-window';
import {connectedTimeCopy} from './connected-time-copy';
import {workerShiftCopy} from './worker-shift-copy';

const words={
 en:{edit:'Edit hours',pending:'Under review',closed:'This shift is in a closed period. Contact your agency to correct it.',failed:'Could not save your correction. Refresh the shift and try again.',kept:'Until approval, the previously recorded hours still count.'},
 pl:{edit:'Zmień godziny',pending:'Do weryfikacji',closed:'Okres jest zamknięty. Skontaktuj się z agencją, aby skorygować zmianę.',failed:'Nie udało się zapisać korekty. Odśwież zmianę i spróbuj ponownie.',kept:'Do zatwierdzenia nadal liczą się poprzednio zapisane godziny.'},
 ru:{edit:'Изменить часы',pending:'На проверке',closed:'Период закрыт. Чтобы исправить смену, обратись в агентство.',failed:'Не удалось сохранить исправление. Обнови смену и попробуй снова.',kept:'До подтверждения учитываются ранее записанные часы.'},
 uk:{edit:'Змінити години',pending:'На перевірці',closed:'Період закрито. Щоб виправити зміну, звернися до агенції.',failed:'Не вдалося зберегти виправлення. Онови зміну та спробуй ще раз.',kept:'До підтвердження враховуються раніше записані години.'},
};
const estimateEditCopy={
 en:'You are changing the expected end time. Hours count only after review.',
 pl:'Zmieniasz przewidywaną godzinę zakończenia. Godziny będą rozliczone po weryfikacji.',
 ru:'Ты меняешь ожидаемое время окончания. Часы зачтут после проверки.',
 uk:'Ти змінюєш очікуваний час закінчення. Години зарахують після перевірки.',
};
const cancellationCopy={
 en:{action:'Cancel shift',prompt:'This shift will disappear from your calendar and totals. You can enter it again. The cancellation is retained for audit.',confirm:'Confirm cancellation',back:'Keep shift',error:'The shift could not be cancelled. Refresh and check its status, or contact the agency.'},
 pl:{action:'Anuluj zmianę',prompt:'Ta zmiana zniknie z kalendarza i podsumowań. Możesz ją wpisać ponownie. Informacja o anulowaniu pozostanie do wglądu podczas kontroli.',confirm:'Potwierdź anulowanie',back:'Zachowaj zmianę',error:'Nie udało się anulować zmiany. Odśwież i sprawdź jej status lub skontaktuj się z agencją.'},
 ru:{action:'Удалить смену из часов',prompt:'Смена исчезнет из календаря и итогов. После этого сможешь записать её заново. Сведения об отмене сохранятся для проверки.',confirm:'Подтвердить удаление',back:'Оставить смену',error:'Не удалось отменить смену. Обнови и проверь её статус или обратись в агентство.'},
 uk:{action:'Видалити зміну з годин',prompt:'Зміна зникне з календаря й підсумків. Ти зможеш записати її знову. Відомості про скасування збережуться для перевірки.',confirm:'Підтвердити видалення',back:'Залишити зміну',error:'Не вдалося скасувати зміну. Онови й перевір її статус або звернись до агентства.'},
};
export function workerEditCopy(language?:string){return words[(language??'en').split('-')[0] as keyof typeof words]??words.en}
export function WorkerShiftEdit({row,organizationId,onClose,mode='edit'}:{row:CalendarShift;organizationId:string;onClose:()=>void;mode?:'edit'|'delete'}){
 const {t,i18n}=useTranslation(),c=workerEditCopy(i18n.resolvedLanguage),connectedCopy=connectedTimeCopy(i18n.language),shiftCopy=workerShiftCopy(i18n.language),heading=useId();
 const connected=row.source==='factory';
 const cancel=cancellationCopy[(i18n.resolvedLanguage??'en').split('-')[0] as keyof typeof cancellationCopy]??cancellationCopy.en;
 const {localDate,breakStatus,breakMinutes,breakTreatment,comment}=row.data;
 const [start,S]=useState(row.data.startTime),[end,E]=useState(row.data.endTime),[issue,I]=useState(''),[busy,B]=useState(false);
 const [confirmCancel,setConfirmCancel]=useState(mode==='delete');
 const hold=useRef(false),operation=useRef(crypto.randomUUID()),cancelOperation=useRef(crypto.randomUUID());
 const gross=elapsedShiftMinutes(localDate,start,end,'Europe/Warsaw'),paid=gross-(breakTreatment==='unpaid'?breakMinutes:0);
 const previewValid=start!==end&&Number.isInteger(gross)&&gross<=1440&&gross>breakMinutes;
 const draft={localDate,startTime:start,endTime:end};
 const estimate=connected&&row.provisional===true&&connectedShiftStillRunning(draft);
 const dateIssue=connected?connectedShiftIssue(draft,row,Date.now(),row.provisional?'started':'completed'):'';
 const valid=previewValid&&!dateIssue&&(!!row.provisional&&connected&&!estimate||start!==row.data.startTime||end!==row.data.endTime)&&
  (!connected||row.editable===true&&!row.data.nfcTaps&&!!row.worksiteId&&typeof row.revision==='number');
 function change(apply:()=>void){apply();operation.current=crypto.randomUUID();I('')}
 async function cancelShift(){
  if(!row.cancellable||!confirmCancel||hold.current)return;
  hold.current=true;B(true);I('');
  try{
   const body={operationId:cancelOperation.current,id:row.id,revision:row.revision,worksiteId:row.worksiteId,confirmed:true};
   const reply=await (connected?factoryHoursCall(organizationId,'worker-cancel',body):timecardCall(organizationId,'worker-cancel',body)) as {id?:string;revision?:number;cancelled?:boolean};
   if(reply.cancelled!==true||reply.id!==row.id||reply.revision!==row.revision!+1)throw Error('uncertain');
   window.dispatchEvent(new Event('timeax-timecards-changed'));onClose();
  }catch(error){I(error instanceof Error&&error.message==='period-closed'?c.closed:cancel.error)}
  finally{hold.current=false;B(false)}
 }
 return <RightDrawer title={mode==='delete'?cancel.action:connected&&row.provisional&&!estimate?connectedCopy.actual:c.edit} eyebrow={row.site} titleId={heading} onClose={onClose} busy={busy}>{close=>
  <form className="workflow-form worker-quick-entry-form" aria-busy={busy} onSubmit={async e=>{
   e.preventDefault();if(!valid||hold.current||confirmCancel)return;hold.current=true;B(true);I('');
   try{
    const body={operationId:operation.current,id:row.id,revision:row.revision,worksiteId:row.worksiteId,localDate,
     startTime:start,endTime:end,breakStatus,breakMinutes,breakTreatment,comment};
    const reply=await (connected?factoryHoursCall(organizationId,'correct',{...body,reason:estimate?connectedCopy.provisional:connectedCopy.actualReason,...(estimate?{allowProvisional:true}:{})}):timecardCall(organizationId,'worker-correct',body)) as {id?:string;targetShiftId?:string;revision?:number;saved?:boolean;state?:string};
    if(!(!connected&&reply.state==='pending'&&reply.targetShiftId===row.id)&&(reply.id!==row.id||reply.saved!==true||reply.revision!==row.revision!+1))throw Error('uncertain');
    window.dispatchEvent(new Event('timeax-timecards-changed'));onClose();
   }catch(error){I(error instanceof Error&&error.message==='period-closed'?c.closed:error instanceof Error&&error.message==='outside-assignment-period'?shiftCopy.outsideAssignment:c.failed)}
   finally{hold.current=false;B(false)}
  }}>
   <p className="field-label--wide">{localDate} · {row.data.startTime}–{row.data.endTime}</p>
   {confirmCancel?<p className="field-label--wide">{cancel.prompt}</p>:<>
   <label className="field-label">{t('workflow.fields.start')}<input type="time" required value={start} disabled={busy} onChange={e=>change(()=>S(e.target.value))}/></label>
   <label className="field-label">{t('workflow.fields.end')}<input type="time" required value={end} disabled={busy} onChange={e=>change(()=>E(e.target.value))}/></label>
   <p className="field-label--wide">{estimate?connectedCopy.estimatedHours:t('workflow.fields.paid')}: {previewValid?minutesLabel(paid):'−'}</p></>}
   {!confirmCancel&&estimate&&!dateIssue&&<p role="status" className="notice-box field-label--wide">{estimateEditCopy[(i18n.resolvedLanguage??'en').split('-')[0] as keyof typeof estimateEditCopy]??estimateEditCopy.en}</p>}
   {!confirmCancel&&dateIssue==='not-started'&&<p role="status" className="notice-box field-label--wide">{connectedCopy.notStarted}</p>}
   {!confirmCancel&&dateIssue==='future-connected'&&<p role="status" className="notice-box field-label--wide">{connectedCopy.future}</p>}
   {dateIssue==='outside-assignment-period'&&<p role="status" className="notice-box field-label--wide">{shiftCopy.outsideAssignment}</p>}
   {issue&&<p role="alert" className="notice-box field-label--wide">{issue}</p>}
   <div className="form-actions field-label--wide">
    {confirmCancel?<><button type="button" className="button button--outline" disabled={busy} onClick={cancelShift}>{cancel.confirm}</button>
     <button type="button" className="button button--quiet" disabled={busy} onClick={()=>{if(mode==='delete')close();else{setConfirmCancel(false);I('')}}}>{cancel.back}</button></>:
     <><button type="submit" className="button button--primary" disabled={!valid||busy}>{t('common.save')}</button>
      {row.cancellable&&<button type="button" className="button button--outline" disabled={busy} onClick={()=>{setConfirmCancel(true);I('')}}>{cancel.action}</button>}
      <button type="button" className="button button--quiet" onClick={close} disabled={busy}>{t('common.cancel')}</button></>}
   </div>
  </form>}</RightDrawer>
}
