import {useId,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {factoryHoursCall,type FactoryHoursContext,type FactoryShift} from './factory-timecards';
import {attendanceCandidates,attendanceIssue,attendanceOperation,attendanceReceiptMatches,attendanceToday,candidateKey} from './foreman-attendance-plan';
import {connectedTimeCopy} from './connected-time-copy';
import {workerShiftCopy} from './worker-shift-copy';

const texts={
 pl:{assign:'Przypisz zmianę',pick:'Wybierz obecnych pracowników',ambiguous:'Kilka zmian NFC — wybierz konkretną zmianę poniżej',recorded:'Godziny już zapisane',reason:'Godziny wpisane z listy obecności',progress:'Potwierdzone zapisy:',failed:'Nie udało się potwierdzić wszystkich zapisów. Sprawdź odświeżoną listę przed ponowieniem.',nfc:'Jeśli jest już zapis NFC, godziny brygadzisty zostaną zapisane obok niego. Jeśli go nie ma, powstanie jedna zmiana z listy obecności.'},
 ru:{assign:'Назначить смену',pick:'Выбери присутствовавших работников',ambiguous:'Несколько NFC-смен — выбери конкретную запись ниже',recorded:'Часы уже записаны',reason:'Часы внесены по листу присутствия',progress:'Подтверждено записей:',failed:'Не все записи удалось подтвердить. Перед повтором проверь обновлённый список.',nfc:'Если смена с карты уже есть, часы руководителя сохранятся рядом. Если её нет, будет создана одна смена из листа присутствия.'},
 uk:{assign:'Призначити зміну',pick:'Вибери присутніх працівників',ambiguous:'Кілька NFC-змін — вибери конкретний запис нижче',recorded:'Години вже записано',reason:'Години внесено за листом присутності',progress:'Підтверджено записів:',failed:'Не всі записи вдалося підтвердити. Перед повтором перевір оновлений список.',nfc:'Якщо зміна з картки вже є, години керівника збережуться поряд. Якщо її немає, буде створено одну зміну з листа присутності.'},
 en:{assign:'Assign shift',pick:'Choose the workers who were present',ambiguous:'Several NFC shifts — select the exact entry below',recorded:'Hours already recorded',reason:'Hours entered from the attendance sheet',progress:'Confirmed records:',failed:'Not all records could be confirmed. Check the refreshed list before retrying.',nfc:'When an NFC shift exists, foreman hours are saved alongside it. If there is no scan, this adds one attendance shift.'},
} as const;
export function ForemanAttendanceEntry({organizationId,site,day,open,assignments,shifts,label,locked,onOpenWorker,onVisible,onBusy,onRefresh}:{
 organizationId:string;site:FactoryHoursContext['sites'][number];day:string;open:boolean;assignments:FactoryHoursContext['assignments'];
 shifts:FactoryShift[];label:(id:string)=>string;locked:boolean;onOpenWorker:(membershipId:string,agencyId:string)=>void;onVisible:(open:boolean)=>void;onBusy:(busy:boolean)=>void;onRefresh:(message:string,error?:boolean)=>void;
}){
 const {t,i18n}=useTranslation(),tt=(k:string)=>t('timecards.'+k),lang=i18n.resolvedLanguage??i18n.language??'pl';
 const copy=texts[lang.split('-')[0] as keyof typeof texts]??texts.pl;
 const [busy,B]=useState(false),[start,S]=useState('06:00'),[end,E]=useState('14:00'),[picked,W]=useState<{day:string;keys:string[]}>({day,keys:[]}),formId=useId();
 if(picked.day!==day)W({day,keys:[]});
 const selection=picked.day===day?picked.keys:[];
 const choose=(keys:string[])=>W({day,keys});
 const pending=useRef(false);
 const time={localDate:day,startTime:start,endTime:end};
 const candidates=attendanceCandidates(site,day,assignments,shifts,Date.now(),time);
 const selected=candidates.filter(c=>!c.reason&&selection.includes(candidateKey(c)));
 const dateIssue=attendanceIssue(time),candidateIssue=selected.map(c=>attendanceIssue(time,c)).find(Boolean);
 const issue=dateIssue||candidateIssue;
 const afterToday=day>attendanceToday();
 const disabled=locked||busy;
 function visible(value:boolean){onVisible(value)}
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
   pending.current=false;B(false);onBusy(false);choose([]);visible(false);
   onRefresh(copy.progress+' '+count+'/'+actions.length+(error?' · '+copy.failed:''),error);
   window.dispatchEvent(new Event('timeax-timecards-changed'));
  }
 }
 if(!open)return <button type="button" className="button button--primary" disabled={disabled||!day||afterToday} aria-expanded={false} onClick={()=>visible(true)}>{copy.assign}</button>;
 return <form id={formId} className="notice-box foreman-attendance-sheet__entry" onSubmit={e=>{e.preventDefault();void save()}}>
  <div className="timecards-pair">
   <label className="field-label">{tt('start')}<input type="time" autoFocus required value={start} disabled={disabled} onChange={e=>{S(e.target.value);choose([])}}/></label>
   <label className="field-label">{tt('end')}<input type="time" required value={end} disabled={disabled} onChange={e=>{E(e.target.value);choose([])}}/></label>
  </div>
  {site.nfcPresenceRequired&&assignments.some(a=>a.nfc===true)&&<p className="muted-copy">{copy.nfc}</p>}
  <fieldset className="foreman-attendance-sheet__picker" disabled={disabled}>
   <legend>{copy.pick} ({selection.length})</legend>
   {candidates.map(item=>{const key=candidateKey(item),checked=selection.includes(key),labelId=formId+'-'+item.person.membershipId+'-'+item.person.agencyId;
    return <div className="foreman-attendance-picker-row" key={key}><input type="checkbox" aria-labelledby={labelId} checked={checked} disabled={!!item.reason||!checked&&selection.length>=100}
     onChange={e=>choose(e.target.checked?[...selection,key]:selection.filter(id=>id!==key))}/>
     <span><button id={labelId} type="button" className="foreman-attendance-worker-link" aria-haspopup="dialog" disabled={disabled}
      onClick={()=>onOpenWorker(item.person.membershipId,item.person.agencyId)}>{label(item.person.membershipId)}</button>
     <small>{item.person.agencyName}{item.shift?' · NFC '+item.shift.data.startTime+'–'+item.shift.data.endTime:''}
      {item.reason?' · '+(item.reason==='ambiguous-nfc'?copy.ambiguous:copy.recorded):''}</small></span>
    </div>
   })}
  </fieldset>
  {selection.length>0&&issue&&<p role="status">{issue==='outside-assignment-period'?workerShiftCopy(lang).outsideAssignment:issue==='future-connected'?connectedTimeCopy(lang).future:tt('invalid')}</p>}
  <div className="form-actions"><button type="submit" className="button button--primary" disabled={disabled||!selected.length||selected.length!==selection.length||!!issue}>{tt('save')}</button>
   <button type="button" className="button button--outline" disabled={disabled} onClick={()=>{choose([]);visible(false)}}>{tt('cancel')}</button></div>
 </form>;
}
