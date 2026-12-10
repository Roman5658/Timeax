import {useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Link} from 'react-router-dom';
import {factoryHoursCall,type FactoryHoursContext,type FactoryShift} from './factory-timecards';
import {ForemanShiftInlineEditor} from './ForemanShiftInlineEditor';
import {NfcTapDetails} from './NfcTapDetails';
import {canObserveAttendance,hasForemanObservation,hasNfcObservationPermission} from './foreman-attendance-plan';

const words={
 pl:{toggle:'Potwierdzaj obecność po rejestracji NFC',on:'Nowe zmiany NFC trafią do ewidencji po potwierdzeniu obecności.',off:'Nowe zmiany NFC trafiają do ewidencji bez potwierdzenia. Wcześniejsze pozycje oczekujące nadal wymagają decyzji.',waiting:'Oczekuje na potwierdzenie obecności',accepted:'Obecność potwierdzona',dropped:'Obecność anulowana',mark:'Obecny',bulk:'Potwierdź wybrane',fix:'Popraw godziny',drop:'Anuluj obecność',restore:'Przywróć zmianę',reason:'Powód zmiany',saved:'Zapisano.',error:'Nie udało się potwierdzić zapisu. Sprawdź aktualne dane przed ponowieniem.'},
 ru:{toggle:'Подтверждать присутствие после сканирования NFC',on:'Новые NFC-смены попадут в табель после подтверждения присутствия.',off:'Новые NFC-смены попадают в табель без подтверждения. Смены, уже ожидающие проверки, нужно обработать отдельно.',waiting:'Ждёт подтверждения присутствия',accepted:'Присутствие подтверждено',dropped:'Присутствие отменено',mark:'Присутствовал',bulk:'Подтвердить выбранных',fix:'Исправить часы',drop:'Отменить присутствие',restore:'Восстановить смену',reason:'Причина изменения',saved:'Сохранено.',error:'Не удалось подтвердить сохранение. Проверь актуальные данные перед повтором.'},
 uk:{toggle:'Підтверджувати присутність після сканування NFC',on:'Нові зміни NFC потраплять до табеля після підтвердження присутності.',off:'Нові зміни NFC потрапляють до табеля без підтвердження. Зміни, що вже очікують перевірки, потрібно опрацювати окремо.',waiting:'Очікує підтвердження присутності',accepted:'Присутність підтверджено',dropped:'Присутність скасовано',mark:'Був присутній',bulk:'Підтвердити вибраних',fix:'Виправити години',drop:'Скасувати присутність',restore:'Відновити зміну',reason:'Причина зміни',saved:'Збережено.',error:'Не вдалося підтвердити збереження. Перевір актуальні дані перед повтором.'},
 en:{toggle:'Confirm attendance after NFC clock-out',on:'New NFC shifts count in the timesheet after attendance is confirmed.',off:'New NFC shifts count without confirmation. Existing pending shifts still need a decision.',waiting:'Attendance not yet confirmed',accepted:'Attendance confirmed',dropped:'Attendance cancelled',mark:'Present',bulk:'Confirm selected',fix:'Correct hours',drop:'Cancel attendance',restore:'Restore shift',reason:'Reason for the change',saved:'Saved.',error:'Could not confirm the save. Check the latest records before trying again.'},
} as const;
export function foremanNfcAttendanceHint(language:string|undefined,enabled:boolean){
 const lang=language?.split('-')[0] as keyof typeof words|undefined;
 const copy=words[lang??'pl']??words.pl;
 return enabled?copy.on:copy.off;
}
export function ForemanNfcAttendance({organizationId,site,day,assignments,shifts,label,locked,onOpenWorker,workerLinkDisabled=false,onRefresh,onBusy}:{
 organizationId:string;site:FactoryHoursContext['sites'][number];day:string;assignments:FactoryHoursContext['assignments'];
 shifts:FactoryShift[];label:(id:string)=>string;locked:boolean;onOpenWorker?:(membershipId:string,agencyId:string)=>void;workerLinkDisabled?:boolean;onRefresh:(message:string,error?:boolean)=>void;onBusy?:(busy:boolean)=>void;
}){
 const {t,i18n}=useTranslation(),lang=(i18n.resolvedLanguage??i18n.language??'pl').split('-')[0];
 const copy=words[lang as keyof typeof words]??words.pl;
 const [picked,setPicked]=useState<Record<string,number>>({}),[editing,setEditing]=useState<{row:FactoryShift;action:'presence-observe'|'presence-correct'|'presence-cancel'|'presence-restore'}>(),[reason,setReason]=useState(''),[busy,setBusy]=useState(false);
 const active=useRef(false);
 const rows=shifts.filter(s=>s.worksite_id===site.id&&s.data.localDate===day&&!!s.data.nfcTaps&&assignments.some(a=>a.membershipId===s.membership_id&&a.agencyId===s.agency_id&&a.worksiteId===site.id));
 const pending=rows.filter(s=>s.data.nfcPresence==='pending'&&!s.sent&&!hasForemanObservation(s));
 const presenceRows=rows.filter(s=>!!s.data.nfcPresence||hasForemanObservation(s)||hasNfcObservationPermission(s));
 const selected=pending.filter(s=>picked[s.id]===s.revision);
 const disabled=locked||busy;
 const fields=(row:FactoryShift)=>({worksiteId:site.id,id:row.id,revision:row.revision,operationId:crypto.randomUUID()});
 async function save(changes:{action:string;body:Record<string,unknown>}[]){
  if(disabled||active.current||changes.length===0)return;
  active.current=true;setBusy(true);onBusy?.(true);let completed=0;
  try{
   for(const change of changes){
    const receipt=await factoryHoursCall(organizationId,change.action,change.body) as {id?:string;revision?:number;state?:string;proposalPending?:boolean};
    if(change.action==='presence-observe'&&(!editing||receipt?.id!==editing.row.id||receipt?.revision!==editing.row.revision+1||receipt?.state!==editing.row.state||receipt?.proposalPending!==true))throw Error('uncertain');
    completed++;
   }
   onRefresh(copy.saved+(changes.length>1?' '+completed+'/'+changes.length:''));
  }catch{onRefresh((changes.length>1?completed+'/'+changes.length+'. ':'')+copy.error,true)}
  finally{active.current=false;setBusy(false);onBusy?.(false);setPicked({});setEditing(undefined);setReason('');window.dispatchEvent(new Event('timeax-timecards-changed'));}
 }
 function begin(row:FactoryShift,action:NonNullable<typeof editing>['action']){setEditing({row,action});setReason('');}
 const assignment=editing&&assignments.find(a=>a.worksiteId===site.id&&a.membershipId===editing.row.membership_id&&a.agencyId===editing.row.agency_id);
 if(!presenceRows.length)return null;
 return <section className="foreman-attendance-sheet__nfc" aria-busy={busy}>

  {!!presenceRows.length&&<ul className="foreman-attendance-sheet__rows">{presenceRows.map(row=>{
   const state=row.data.nfcPresence,name=label(row.membership_id);
   const observed=hasForemanObservation(row),canObserve=site.nfcPresenceRequired===true&&canObserveAttendance(row);
   const mayChange=!row.sent&&!observed&&(state==='pending'||state==='confirmed'&&row.state==='ready');
   return <li className="foreman-attendance-sheet__row" key={row.id} data-presence={state}>
    <div>{onOpenWorker?<button type="button" className="foreman-attendance-worker-link" aria-haspopup="dialog" disabled={workerLinkDisabled||busy} onClick={()=>onOpenWorker(row.membership_id,row.agency_id)}>{name}</button>:<strong>{name}</strong>}<small>{observed?t('nav.attendanceChooseTime'):state==='pending'?copy.waiting:state==='confirmed'?copy.accepted:state==='cancelled'?copy.dropped:undefined}</small></div>
    <strong>{row.data.startTime}–{row.data.endTime}</strong>
    {observed&&<Link className="button button--outline button--small" to={'/workspace/'+organizationId+'/timesheets?'+new URLSearchParams({site:site.id,month:day.slice(0,7)})}>{t('nav.attendanceChooseTime')}</Link>}
    {state==='pending'&&!row.sent&&!observed&&<label className="timecards-check"><input type="checkbox" checked={picked[row.id]===row.revision} disabled={disabled||!!editing}
     aria-label={copy.mark+': '+name+' '+row.data.startTime} onChange={e=>setPicked({...picked,[row.id]:e.target.checked?row.revision:0})}/>{copy.mark}</label>}
    <details className="foreman-attendance-sheet__details"><summary>{t('nav.attendanceActions')}</summary>
    <NfcTapDetails data={row.data}/>
    <div className="form-actions">
    {(canObserve||mayChange&&state==='confirmed')&&<button type="button" className="button button--outline button--small" disabled={disabled||!!editing} onClick={()=>begin(row,canObserve?'presence-observe':'presence-correct')}>{canObserve?t('nav.attendanceEnterForemanHours'):copy.fix}</button>}
    {mayChange&&<>
    <button type="button" className="button button--outline button--small" disabled={disabled||!!editing} onClick={()=>begin(row,'presence-cancel')}>{copy.drop}</button></>}
    {state==='cancelled'&&!row.sent&&<button type="button" className="button button--outline button--small" disabled={disabled||!!editing} onClick={()=>begin(row,'presence-restore')}>{copy.restore}</button>}
    </div></details>
    {editing?.row.id===row.id&&assignment&&(editing.action==='presence-correct'||editing.action==='presence-observe'?
     <ForemanShiftInlineEditor key={row.id+':'+row.revision} shift={row} assignment={assignment} name={name} busy={disabled} lockDate
      onCancel={()=>setEditing(undefined)} onSave={body=>void save([{action:editing.action,body}])}/>:
     <form className="auth-form" onSubmit={e=>{e.preventDefault();if(reason.trim().length<2)return;void save([{action:editing.action,body:{...fields(row),reason:reason.trim()}}])}}>
      <label className="field-label">{copy.reason}<input required minLength={2} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} disabled={disabled}/></label>
      <div className="form-actions"><button className="button button--primary" disabled={disabled||reason.trim().length<2}>{editing.action==='presence-cancel'?copy.drop:copy.restore}</button>
      <button type="button" className="button button--outline" disabled={disabled} onClick={()=>setEditing(undefined)}>{t('common.cancel')}</button></div>
     </form>)}
   </li>
  })}</ul>}
  {!!pending.length&&<button type="button" className="button button--primary" disabled={!selected.length||disabled||!!editing}
   onClick={()=>void save(selected.map(row=>({action:'presence-confirm',body:fields(row)})))}>{copy.bulk} ({selected.length})</button>}
 </section>;
}
