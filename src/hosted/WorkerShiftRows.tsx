import {useEffect,useId,useState,type ReactNode} from 'react';
import {useLocation} from 'react-router-dom';
import {ChevronDown,ChevronUp,CircleAlert} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {minutesLabel} from './timecards';
import type {CalendarShift} from './worker-calendar-data';
import {shiftDayMarks} from './shift-day-marks';
import {ShiftDayBadge} from './ShiftDayBadge';
import {NfcTapDetails} from './NfcTapDetails';
import {connectedTimeCopy} from './connected-time-copy';
import {ConnectedShiftConfirmation} from './ConnectedShiftConfirmation';
import {WorkerShiftEdit,workerEditCopy} from './WorkerShiftEdit';
import '../styles/worker-shift-rows.css';

const copy={
 en:{day:'Day',time:'Start – end',duration:'Worked',details:'Shift details',nextDay:'Next day',remove:'Delete',removeLabel:'Delete shift',removeBlocked:'You can delete your own manual or card shift before it is corrected, closed, or included in payroll.'},
 pl:{day:'Dzień',time:'Początek – koniec',duration:'Przepracowano',details:'Szczegóły zmiany',nextDay:'Następny dzień',remove:'Usuń',removeLabel:'Usuń zmianę',removeBlocked:'Możesz usunąć własną zmianę wpisaną ręcznie lub kartą, jeśli nie została skorygowana, zamknięta ani rozliczona.'},
 ru:{day:'День',time:'Начало – конец',duration:'Отработано',details:'Детали смены',nextDay:'На следующий день',remove:'Удалить',removeLabel:'Удалить смену',removeBlocked:'Можно удалить свою смену, записанную вручную или картой, пока её не исправили, не закрыли и не включили в расчёт.'},
 uk:{day:'День',time:'Початок – кінець',duration:'Відпрацьовано',details:'Деталі зміни',nextDay:'Наступного дня',remove:'Видалити',removeLabel:'Видалити зміну',removeBlocked:'Можна видалити власну зміну, записану вручну або карткою, якщо її ще не виправлено, не закрито й не враховано в розрахунку.'},
} as const;

type DayGroup={day:string;shifts:CalendarShift[];notes?:ReactNode};
export function WorkerShiftRows({groups,organizationId,focusDay,focusRef,revisionDetails}:{
 groups:DayGroup[];organizationId?:string;focusDay?:string;focusRef?:(element:HTMLTableSectionElement|null)=>void;revisionDetails?:(row:CalendarShift)=>ReactNode;
}){
 const {t,i18n}=useTranslation(),language=i18n.resolvedLanguage||'pl';
 const c=copy[language.split('-')[0] as keyof typeof copy]??copy.en;
 const [expanded,setExpanded]=useState<string>(),[edit,setEdit]=useState<{organizationId:string;row:CalendarShift;mode:'edit'|'delete'}>(),prefix=useId();
 const location=useLocation();
 const target=location.hash.match(/^#factory-shift-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/)?.[1];
 const focused=target&&groups.some(g=>g.shifts.some(s=>s.id===target&&s.source==='factory'))?target:undefined;
 useEffect(()=>{
  if(!focused)return;
  setExpanded('factory-'+focused);
  const el=document.getElementById('factory-shift-'+focused);
  el?.focus({preventScroll:true});el?.scrollIntoView({block:'nearest'});
 },[focused,location.key]);
 const marks=shiftDayMarks(groups.flatMap(g=>g.shifts),()=>'',row=>row.source+'-'+row.id);
 const editCopy=workerEditCopy(language),connectedCopy=connectedTimeCopy(language);
 const day=new Intl.DateTimeFormat(language,{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
 const dayCell=(value:string)=><th scope="row"><time dateTime={value}>{day.format(new Date(value+'T12:00:00Z'))}</time></th>;
 if(!groups.length)return null;
 return <><table className="worker-shift-rows" aria-label={t('dashboard.statShifts')}>
  <thead><tr><th scope="col">{c.day}</th><th scope="col">{c.time}</th><th scope="col">{c.duration}</th></tr></thead>
  {groups.map(group=><tbody key={group.day} ref={group.day===focusDay?focusRef:undefined} tabIndex={group.day===focusDay?-1:undefined}>
   {group.shifts.map(row=>{
    const {localDate,startTime,endTime,paidMinutes,breakStatus,breakTreatment,breakMinutes,comment}=row.data;
    const status=row.provisional?connectedCopy.provisional:t((row.source==='internal'?'timecards.':'factoryHours.')+row.status);
    const needsAttention=['needs-review','needs-confirmation','disputed'].includes(row.status),confirmation=row.source==='factory'&&row.status==='needs-confirmation';
    const overnight=endTime<startTime,key=row.source+'-'+row.id,isOpen=expanded===key;
    const moreLabel=[c.details,day.format(new Date(localDate+'T12:00:00Z')),startTime+'–'+endTime,needsAttention?status:''].filter(Boolean).join(', ');
    return <WorkerShiftTableRow key={key} row={
     <tr id={row.source==='factory'?'factory-shift-'+row.id:undefined} tabIndex={row.source==='factory'?-1:undefined}>
      {dayCell(localDate)}
      <td className="worker-shift-rows__time">{startTime}–{endTime}{overnight&&<small title={c.nextDay} aria-label={c.nextDay}> +1</small>}
       <ShiftDayBadge mark={marks.get(key)} language={language} site={row.site}/>
       {organizationId&&row.cancellable===true&&!row.pendingCorrection&&<button type="button" className="worker-shift-rows__delete" aria-label={[c.removeLabel,day.format(new Date(localDate+'T12:00:00Z')),startTime+'–'+endTime].join(', ')} onClick={()=>setEdit({organizationId,row,mode:'delete'})}>{c.remove}</button>}</td>
      <td className="worker-shift-rows__duration"><span>{row.provisional&&<small>{connectedCopy.estimatedHours}: </small>}{minutesLabel(paidMinutes)}{row.pendingCorrection&&<span className="status-pill"> {editCopy.pending}</span>}</span><button type="button" className="worker-shift-rows__toggle" title={moreLabel} aria-label={moreLabel} aria-expanded={isOpen} aria-controls={prefix+key} onClick={()=>setExpanded(isOpen?undefined:key)}>
       {(confirmation||row.provisional)&&<span className="status-pill">{status}</span>}{needsAttention&&<CircleAlert size={14} aria-hidden="true"/>}{isOpen?<ChevronUp size={15} aria-hidden="true"/>:<ChevronDown size={15} aria-hidden="true"/>}
      </button></td>
     </tr>
    } details={<tr id={prefix+key} hidden={!isOpen} className="worker-shift-rows__detail"><td colSpan={3}><div className="worker-shift-rows__content">
     <p>{[row.site,status].filter(Boolean).join(' · ')}</p>
     <p>{t('timecards.break')}: {breakStatus==='not-reported'?t('workflow.breakReport.notReported'):breakStatus==='not-taken'?t('breaks.notTaken'):[t(breakTreatment==='paid'?'workflow.breakReport.paidChoice':'workflow.breakReport.unpaidChoice'),minutesLabel(breakMinutes)].join(' · ')}</p>
     {comment&&<p>{comment}</p>}
     {row.provisional&&<p>{connectedCopy.estimate}</p>}
     {<NfcTapDetails data={row.data}/>}
     {isOpen&&confirmation&&organizationId&&row.worksiteId&&row.revision!==undefined&&<ConnectedShiftConfirmation key={key+':'+row.revision} organizationId={organizationId} worksiteId={row.worksiteId} id={row.id} revision={row.revision}/>}
     {isOpen&&organizationId&&row.editable&&!row.pendingCorrection&&<button type="button" className="button button--outline button--small" onClick={()=>setEdit({organizationId,row,mode:'edit'})}>{row.provisional?connectedCopy.actual:editCopy.edit}</button>}
     {isOpen&&organizationId&&row.source==='internal'&&row.status==='archived'&&row.revision!==undefined&&<p>{editCopy.closed}</p>}
     {isOpen&&organizationId&&row.source==='internal'&&row.editable&&!row.pendingCorrection&&row.cancellable!==true&&<p>{c.removeBlocked}</p>}
     {isOpen&&revisionDetails?.(row)}
    </div></td></tr>}/>;
   })}
   {group.notes&&<tr>{dayCell(group.day)}<td colSpan={2}><div className="worker-shift-rows__notes">{group.notes}</div></td></tr>}
  </tbody>)}
 </table>{edit&&organizationId&&edit.organizationId===organizationId&&<WorkerShiftEdit key={edit.row.id+'-'+edit.mode} row={edit.row} organizationId={organizationId} mode={edit.mode} onClose={()=>setEdit(undefined)}/>}</>;
}

function WorkerShiftTableRow({row,details}:{row:ReactNode;details:ReactNode}){
 return <>{row}{details}</>;
}
