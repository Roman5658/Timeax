import {useRef,useState,type FormEvent} from 'react';
import {useTranslation} from 'react-i18next';
export const shiftCancelWords={
 ru:{open:'Удалить смену',explain:'Часы исчезнут из календаря и табеля. Работник получит уведомление с причиной.',reason:'Причина удаления',confirm:'Удалить и уведомить',closed:'Этот табель уже закрыт или отправлен. Верните его на проверку, если это ещё возможно.',conflict:'Смена изменилась. Обновите часы и проверьте её.',unresolved:'Сначала завершите проверку этой смены.',error:'Не удалось подтвердить удаление. Проверьте часы перед повтором.',saved:'Смена удалена. Работнику отправлено уведомление.',agency:'Агентство удалило вашу смену',leader:'Руководитель удалил вашу смену',factory:'Производство удалило вашу смену'},
 pl:{open:'Usuń zmianę',explain:'Godziny znikną z kalendarza i ewidencji. Pracownik dostanie powiadomienie z powodem.',reason:'Powód usunięcia',confirm:'Usuń i powiadom',closed:'Ewidencja jest już zamknięta lub wysłana. Zwróć ją do weryfikacji, jeśli jest to jeszcze możliwe.',conflict:'Zmiana została zmodyfikowana. Odśwież godziny i sprawdź wpis.',unresolved:'Najpierw zakończ weryfikację tej zmiany.',error:'Nie udało się potwierdzić usunięcia. Przed ponowieniem sprawdź godziny.',saved:'Zmiana usunięta. Pracownik otrzymał powiadomienie.',agency:'Agencja usunęła Twoją zmianę',leader:'Kierownik usunął Twoją zmianę',factory:'Zakład usunął Twoją zmianę'},
 en:{open:'Delete shift',explain:'The hours will disappear from the calendar and timesheet. The worker will receive a notice with the reason.',reason:'Reason for deletion',confirm:'Delete and notify',closed:'This timesheet is already closed or sent. Return it for review if that is still available.',conflict:'The shift has changed. Refresh the hours and check the entry.',unresolved:'Finish reviewing the shift first.',error:'Could not confirm deletion. Check the hours before trying again.',saved:'Shift deleted. The worker was notified.',agency:'The agency deleted your shift',leader:'Your supervisor deleted your shift',factory:'The factory deleted your shift'},
 uk:{open:'Видалити зміну',explain:'Години зникнуть із календаря й табеля. Працівник отримає сповіщення з причиною.',reason:'Причина видалення',confirm:'Видалити й сповістити',closed:'Табель уже закрито або надіслано. Поверніть його на перевірку, якщо це ще можливо.',conflict:'Зміну вже змінено. Оновіть години та перевірте запис.',unresolved:'Спочатку завершіть перевірку цієї зміни.',error:'Не вдалося підтвердити видалення. Перевірте години перед повторною спробою.',saved:'Зміну видалено. Працівнику надіслано сповіщення.',agency:'Агентство видалило вашу зміну',leader:'Керівник видалив вашу зміну',factory:'Виробництво видалило вашу зміну'}
};
export const staffCancelCopy=(lang='en')=>shiftCancelWords[lang.split('-')[0] as keyof typeof shiftCancelWords]??shiftCancelWords.en;
export function isStaffCancellation(entry:{kind:string;payload:Record<string,string|number>}){
 return entry.kind==='message'&&entry.payload.system==='shift-cancelled'&&typeof entry.payload.localDate==='string'&&typeof entry.payload.text==='string'
  &&['agency_admin','team_leader','factory_admin'].includes(String(entry.payload.actorRole));
}
export function staffCancellationTitle(payload:Record<string,string|number>,lang?:string){
 const c=staffCancelCopy(lang);return payload.actorRole==='team_leader'?c.leader:payload.actorRole==='factory_admin'?c.factory:c.agency;
}
export async function confirmedShiftCancellation(call:(body:CancelInput)=>Promise<unknown>,body:CancelInput,ownStaff=false){
 const r=await call(body) as {id?:string;revision?:number;cancelled?:boolean;status?:string};
 if(r?.id!==body.id||r.revision!==body.revision+1||(ownStaff?r.status!=='cancelled':r.cancelled!==true))throw Error('uncertain');
 window.dispatchEvent(new Event('timeax-timecards-changed'));
 window.dispatchEvent(new Event('timeax-team-changed'));
}
type CancelInput={id:string;worksiteId:string;revision:number;reason:string;confirmed:true;operationId:string};
export function StaffShiftCancel({id,worksiteId,revision,disabled,onCancel,onBusy,description}:{
 id:string;worksiteId:string;revision:number;disabled?:boolean;description?:string;onCancel:(body:CancelInput)=>Promise<void>;onBusy?:(busy:boolean)=>void
}){
 const {t,i18n}=useTranslation(),c=staffCancelCopy(i18n.resolvedLanguage??i18n.language);
 const [open,setOpen]=useState(false),[reason,setReason]=useState(''),[error,setError]=useState(''),[busy,B]=useState(false);
 const attempt=useRef<{reason:string;operationId:string}|undefined>(undefined),pending=useRef(false);
 async function submit(e:FormEvent){
  e.preventDefault();const clean=reason.trim();
  if(pending.current||disabled||clean.length<2||clean.length>500||/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(clean))return;
  pending.current=true;B(true);onBusy?.(true);setError('');
  if(attempt.current?.reason!==clean)attempt.current={reason:clean,operationId:crypto.randomUUID()};
  try{await onCancel({id,worksiteId,revision,reason:clean,confirmed:true,operationId:attempt.current.operationId});setOpen(false);setReason('');attempt.current=undefined}
  catch(e){const kind=(e as Error).message;setError(kind==='period-closed'?c.closed:kind==='conflict'?c.conflict:kind==='unresolved'?c.unresolved:c.error)}
  finally{pending.current=false;B(false);onBusy?.(false)}
 }
 return open?<form className="notice-box" onSubmit={submit} aria-busy={busy}>
  {description&&<strong>{description}</strong>}<p>{c.explain}</p>
  <label className="field-label">{c.reason}<input required maxLength={500} minLength={2} value={reason} disabled={busy||disabled} onChange={e=>setReason(e.target.value)}/></label>
  {error&&<p role="alert">{error}</p>}
  <div className="form-actions"><button type="submit" className="button button--outline button--small" disabled={busy||disabled||reason.trim().length<2}>{c.confirm}</button>
   <button type="button" className="button button--quiet button--small" disabled={busy||disabled} onClick={()=>{setOpen(false);setError('')}}>{t('common.cancel')}</button></div>
 </form>:<button type="button" className="button button--outline button--small" disabled={disabled} onClick={()=>setOpen(true)}>{c.open}</button>;
}
