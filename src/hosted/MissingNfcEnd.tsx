import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useMemberNames} from './MemberNames';
import {useBellAnchor} from './notification-navigation';

const labels={
 ru:['Нет отметки конца смены','Забыл отсканироваться','Начало по NFC','Фактический конец (время Варшавы)','Комментарий (необязательно)','Отправить на проверку','Подтвердить смену','Отклонить','Ожидает проверки компании','Компания подтвердила смену','Компания отклонила заявку','Прочитано','Не удалось сохранить. Проверьте время и попробуйте ещё раз.','Часы появятся в календаре и табеле после подтверждения.','Работник сообщил фактический конец','Не было скана конца смены','Нет смен, требующих проверки.','Укажите только сведения о смене. Не добавляйте диагнозы, медицинские документы и другие лишние личные данные.'],
 uk:['Немає відмітки про кінець зміни','Забув відскануватися','Початок за NFC','Фактичний кінець (час Варшави)','Коментар (необов’язково)','Надіслати на перевірку','Підтвердити зміну','Відхилити','Чекає на перевірку компанії','Компанія підтвердила зміну','Компанія відхилила заявку','Прочитано','Не вдалося зберегти. Перевірте час і спробуйте ще раз.','Години з’являться в календарі й табелі після підтвердження.','Працівник повідомив фактичний кінець','Не було сканування кінця зміни','Немає змін, які потребують перевірки.','Вкажіть лише відомості про зміну. Не додавайте діагнози, медичні документи чи інші зайві персональні дані.'],
 pl:['Brak odbicia na koniec zmiany','Nie udało mi się odbić','Początek z NFC','Rzeczywisty koniec (czas warszawski)','Komentarz (opcjonalnie)','Wyślij do sprawdzenia','Zatwierdź zmianę','Odrzuć','Oczekuje na sprawdzenie przez firmę','Firma zatwierdziła zmianę','Firma odrzuciła zgłoszenie','Oznacz jako przeczytane','Nie udało się zapisać. Sprawdź godzinę i spróbuj ponownie.','Godziny pojawią się w kalendarzu i ewidencji po zatwierdzeniu.','Pracownik podał rzeczywisty koniec','Brak odbicia na koniec zmiany','Brak zmian do sprawdzenia.','Podaj tylko informacje o zmianie. Nie wpisuj diagnoz ani innych zbędnych danych osobowych i nie dołączaj dokumentów medycznych.'],
 en:['Missing clock-out','I missed the clock-out','NFC clock-in','Actual end (Warsaw time)','Comment (optional)','Send for review','Approve shift','Reject','Awaiting company review','The company approved the shift','The company rejected the request','Mark as read','Could not save. Check the time and try again.','Hours appear in the calendar and timesheet after approval.','The worker reported an end time','No NFC clock-out was recorded','No shifts need review.','Include only information about the shift. Do not add diagnoses, medical documents or other unnecessary personal information.'],
};
export function missingEndCopy(lang?:string){return labels[lang?.split('-')[0] as keyof typeof labels]??labels.en}
type Status='open'|'needs-end'|'submitted'|'approved'|'rejected';
export type MissingEnd={id:string;site:string;siteId:string;memberId:string;start:string;status:Status;noticeAt?:string;endLocal?:string|null;comment?:string|null};
const uuid=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
async function request(org:string,action:string,input:Record<string,string>,signal?:AbortSignal){
 const r=await fetch('/api/nfc/stationary-clock/missing-end',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
   headers:{'Content-Type':'application/json'},body:JSON.stringify({organizationId:org,action,input}),signal});
 if(!r.ok||r.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error('unavailable');
 return r.json();
}
export function useMissingNfcEnds(org:string|undefined,agency:boolean){
 const [rows,setRows]=useState<MissingEnd[]>([]),[version,setVersion]=useState(0),[pendingCount,setPendingCount]=useState(0),[readyOrg,setReadyOrg]=useState<string>();
 useEffect(()=>{
  setReadyOrg(undefined);setRows([]);setPendingCount(0);if(!org)return;
  const controller=new AbortController();let pending=false;
  async function load(){if(!org||pending||document.hidden)return;pending=true;
   try{const r=await request(org,'list',{},controller.signal);
    if(!controller.signal.aborted&&r.role===(agency?'agency_admin':'worker')&&Array.isArray(r.items)&&r.items.length<=30&&r.items.every((v:MissingEnd)=>
     uuid(v.id)&&uuid(v.memberId)&&uuid(v.siteId)&&typeof v.site==='string'&&Number.isFinite(Date.parse(v.start))
     &&['open','needs-end','submitted','approved','rejected'].includes(v.status))&&Number.isSafeInteger(r.pendingCount)&&r.pendingCount>=0){setRows(r.items);setPendingCount(r.pendingCount);setReadyOrg(org);}
   }catch{/* Preserve the last confirmed state after a transient failure. */}
   finally{pending=false}
  }
  void load();const tick=window.setInterval(load,60000);
  window.addEventListener('focus',load);document.addEventListener('visibilitychange',load);
  return()=>{controller.abort();window.clearInterval(tick);window.removeEventListener('focus',load);document.removeEventListener('visibilitychange',load);window.removeEventListener('timeax-timecards-changed',load)};
 },[org,agency,version]);
 return {rows,pendingCount,ready:!!org&&readyOrg===org,refresh:()=>setVersion(x=>x+1)};
}
export const missingEndAnchor=(id:string)=>'nfc-missing-end-'+id;
export function MissingNfcEndPanel({org,agency,rows,refresh,pendingCount=0}:{org:string;agency:boolean;rows:MissingEnd[];refresh:()=>void;pendingCount?:number}){
 const {i18n}=useTranslation(),c=missingEndCopy(i18n.resolvedLanguage),{label}=useMemberNames(agency&&rows.length?org:undefined);
 useBellAnchor(!!rows.length);
 if(!agency&&!rows.length)return null;
 return <section className="dashboard-panel">
  <h2>{c[0]} {agency&&pendingCount>0&&<span className="timeax-review-count">{pendingCount}</span>}</h2>
  {agency&&!rows.length&&<p>{c[16]}</p>}
  {!agency&&<p className="muted-copy">{c[13]}</p>}
  {rows.map(v=><MissingEndCard key={v.id+':'+v.status} org={org} agency={agency} v={v} label={agency?label(v.memberId):undefined} refresh={refresh}/>)}
 </section>;
}
function MissingEndCard({org,agency,v,label,refresh}:{org:string;agency:boolean;v:MissingEnd;label?:string;refresh:()=>void}){
 const {i18n}=useTranslation(),c=missingEndCopy(i18n.resolvedLanguage);
 const d=new Intl.DateTimeFormat(i18n.resolvedLanguage,{timeZone:'Europe/Warsaw',dateStyle:'short',timeStyle:'short'});
 const [show,setShow]=useState(agency),[end,setEnd]=useState(v.endLocal??''),[comment,setComment]=useState(''),[busy,B]=useState(false),[error,E]=useState(false);
 const locked=useRef(false);
 const canEdit=agency||v.status==='open'||v.status==='needs-end';
 async function submit(action:string,input:Record<string,string>){
  if(locked.current)return;locked.current=true;B(true);E(false);
  try{
   const r=await request(org,action,{...input,id:v.id});
   if(r.id!==v.id||r.state!==({report:'submitted',approve:'approved',reject:'rejected',seen:'seen'} as Record<string,string>)[action])throw Error();
   refresh();window.dispatchEvent(new Event('timeax-timecards-changed'));
  }catch{E(true)}finally{locked.current=false;B(false)}
 }
 return <article className="notice-box" id={missingEndAnchor(v.id)} tabIndex={-1}>
  <h3>{[label,v.site].filter(Boolean).join(' · ')}</h3>
  <p>{c[2]}: <strong>{d.format(new Date(v.start))}</strong></p>
  {agency&&v.comment&&<p>{v.comment}</p>}
  {v.status==='submitted'&&<p>{agency?c[14]:c[8]}</p>}
  {v.status==='approved'&&<p>{c[9]}{v.endLocal?' · '+v.endLocal.replace('T',' '):''}</p>}
  {v.status==='rejected'&&<p>{c[10]}</p>}
  {!agency&&(v.status==='approved'||v.status==='rejected')&&<button type="button" className="button button--outline" disabled={busy} onClick={()=>void submit('seen',{})}>{c[11]}</button>}
  {!show&&canEdit&&<button type="button" className="button button--outline" onClick={()=>setShow(true)}>{c[1]}</button>}
  {show&&canEdit&&<form className="auth-form" onSubmit={e=>{e.preventDefault();if(!end)return;void submit(agency?'approve':'report',agency?{endLocal:end}:{endLocal:end,comment:comment.trim()})}}>
   <label className="field-label">{c[3]}<input type="datetime-local" value={end} onChange={e=>setEnd(e.target.value)} required disabled={busy}/></label>
   {!agency&&<label className="field-label">{c[4]}<textarea aria-describedby={missingEndAnchor(v.id)+'-comment-help'} rows={2} maxLength={500} value={comment} onChange={e=>setComment(e.target.value.replace(/[\r\n]+/g,' '))} disabled={busy}/></label>}
   {!agency&&<p className="muted-copy" id={missingEndAnchor(v.id)+'-comment-help'}>{c[17]}</p>}
   <div className="form-actions"><button className="button button--primary" disabled={busy||!end}>{agency?c[6]:c[5]}</button>
   {agency&&<button type="button" className="button button--outline" disabled={busy} onClick={()=>void submit('reject',{})}>{c[7]}</button>}</div>
  </form>}
  {error&&<p role="alert">{c[12]}</p>}
 </article>;
}
