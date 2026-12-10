import {useId,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {factoryHoursCall,type FactoryHoursContext,type FactoryShift} from './factory-timecards';
import {attendanceCandidates,attendanceOperation,attendanceReceiptMatches,candidateKey} from './foreman-attendance-plan';
import {connectedShiftIssue} from './connected-shift-window';
import {connectedTimeCopy} from './connected-time-copy';
import {workerShiftCopy} from './worker-shift-copy';

const texts={
 pl:{assign:'Przypisz zmianę',pick:'Wybierz obecnych pracowników',missing:'Brak zakończonej zmiany NFC',ambiguous:'Kilka zmian NFC — wybierz konkretną zmianę poniżej',recorded:'Godziny już zapisane',reason:'Godziny wpisane z listy obecności',progress:'Potwierdzone zapisy:',failed:'Nie udało się potwierdzić wszystkich zapisów. Sprawdź odświeżoną listę przed ponowieniem.',nfc:'Godziny brygadzisty zostaną zapisane obok odczytu NFC. Czas rozliczenia wybierzesz w ewidencji.'},
 ru:{assign:'Назначить смену',pick:'Выбери присутствовавших работников',missing:'Ещё нет завершённой NFC-смены',ambiguous:'Несколько NFC-смен — выбери конкретную запись ниже',recorded:'Часы уже записаны',reason:'Часы внесены по листу присутствия',progress:'Подтверждено записей:',failed:'Не все записи удалось подтвердить. Перед повтором проверь обновлённый список.',nfc:'Часы бригадира сохранятся рядом с отметками карты. Время для расчёта выбирается в табеле.'},
 uk:{assign:'Призначити зміну',pick:'Вибери присутніх працівників',missing:'Ще немає завершеної NFC-зміни',ambiguous:'Кілька NFC-змін — вибери конкретний запис нижче',recorded:'Години вже записано',reason:'Години внесено за листом присутності',progress:'Підтверджено записів:',failed:'Не всі записи вдалося підтвердити. Перед повтором перевір оновлений список.',nfc:'Години бригадира збережуться поряд із відмітками картки. Час для розрахунку вибереш у табелі.'},
 en:{assign:'Assign shift',pick:'Choose the workers who were present',missing:'There is no completed NFC shift yet',ambiguous:'Several NFC shifts — select the exact entry below',recorded:'Hours already recorded',reason:'Hours entered from the attendance sheet',progress:'Confirmed records:',failed:'Not all records could be confirmed. Check the refreshed list before retrying.',nfc:'Foreman hours are saved alongside the NFC record. Choose the payable hours in the timesheet.'},
} as const;
export function ForemanAttendanceEntry({organizationId,site,day,assignments,shifts,label,locked,onVisible,onBusy,onRefresh}:{
 organizationId:string;site:FactoryHoursContext['sites'][number];day:string;assignments:FactoryHoursContext['assignments'];
 shifts:FactoryShift[];label:(id:string)=>string;locked:boolean;onVisible:(open:boolean)=>void;onBusy:(busy:boolean)=>void;onRefresh:(message:string,error?:boolean)=>void;
}){
 const {t,i18n}=useTranslation(),tt=(k:string)=>t('timecards.'+k),lang=i18n.resolvedLanguage??i18n.language??'pl';
 const copy=texts[lang.split('-')[0] as keyof typeof texts]??texts.pl;
 const [open,O]=useState(false),[busy,B]=useState(false),[date,D]=useState(day),[start,S]=useState('06:00'),[end,E]=useState('14:00'),[selection,W]=useState<string[]>([]),formId=useId();
 const pending=useRef(false);
 const time={localDate:date,startTime:start,endTime:end};
 const candidates=attendanceCandidates(site,date,assignments,shifts,Date.now(),time);
 const selected=candidates.filter(c=>!c.reason&&selection.includes(candidateKey(c)));
 const dateIssue=connectedShiftIssue(time,{}),candidateIssue=selected.map(c=>connectedShiftIssue(time,c.person)).find(Boolean);
 const issue=dateIssue||candidateIssue;
 const disabled=locked||busy;
 function visible(value:boolean){O(value);onVisible(value)}
 async function save(){
  if(disabled||pending.current||!selected.length||selected.length!==selection.length||selected.length>100||issue)return;
  const actions=selected.map(c=>attendanceOperation(c,time,crypto.randomUUID(),copy.reason));
  if(actions.some(a=>!a))return;
  pending.current=true;B(true);onBusy(true);
  let count=0,error=false;
  try{
   for(const a of actions){
    if(!a||!attendanceReceiptMatches(a,await factoryHoursCall(organizationId,a.action,a.body)))throw Error('uncertain');
    count++;
   }
  }catch{error=true}
  finally{
   pending.current=false;B(false);onBusy(false);W([]);visible(false);
   onRefresh(copy.progress+' '+count+'/'+actions.length+(error?' · '+copy.failed:''),error);
   window.dispatchEvent(new Event('timeax-timecards-changed'));
  }
 }
 if(!open)return <button type="button" className="button button--primary" disabled={disabled||!day} aria-expanded={false} onClick={()=>visible(true)}>{copy.assign}</button>;
 return <form id={formId} className="notice-box foreman-attendance-sheet__entry" onSubmit={e=>{e.preventDefault();void save()}}>
  <h3>{copy.assign}</h3>
  <div className="foreman-attendance-sheet__entry-hours">
   <label className="field-label">{tt('date')}<input type="date" autoFocus required value={date} disabled={disabled} onChange={e=>{D(e.target.value);W([])}}/></label>
   <label className="field-label">{tt('start')}<input type="time" required value={start} disabled={disabled} onChange={e=>{S(e.target.value);W([])}}/></label>
   <label className="field-label">{tt('end')}<input type="time" required value={end} disabled={disabled} onChange={e=>{E(e.target.value);W([])}}/></label>
  </div>
  {site.nfcPresenceRequired&&assignments.some(a=>a.nfc===true)&&<p className="muted-copy">{copy.nfc}</p>}
  <fieldset className="foreman-attendance-sheet__picker" disabled={disabled}>
   <legend>{copy.pick} ({selection.length})</legend>
   {candidates.map(item=>{const key=candidateKey(item),checked=selection.includes(key);
    return <label className="timecards-check" key={key}><input type="checkbox" checked={checked} disabled={!!item.reason||!checked&&selection.length>=100}
     onChange={e=>W(e.target.checked?[...selection,key]:selection.filter(id=>id!==key))}/>
     <span><strong>{label(item.person.membershipId)}</strong><small>{item.person.agencyName}{item.shift?' · NFC '+item.shift.data.startTime+'–'+item.shift.data.endTime:''}
      {item.reason?' · '+(item.reason==='missing-nfc'?copy.missing:item.reason==='ambiguous-nfc'?copy.ambiguous:copy.recorded):''}</small></span>
    </label>
   })}
  </fieldset>
  {selection.length>0&&issue&&<p role="status">{issue==='outside-assignment-period'?workerShiftCopy(lang).outsideAssignment:issue==='future-connected'?connectedTimeCopy(lang).future:tt('invalid')}</p>}
  <div className="form-actions"><button type="submit" className="button button--primary" disabled={disabled||!selected.length||!!issue}>{tt('save')}</button>
   <button type="button" className="button button--outline" disabled={disabled} onClick={()=>{W([]);visible(false)}}>{tt('cancel')}</button></div>
 </form>;
}
