import {useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {factoryHoursCall} from './factory-timecards';

const copy={
 pl:{action:'Zgłoś zmianę do sprawdzenia',reason:'Co trzeba sprawdzić?',submit:'Wyślij do brygadzisty',sent:'Prośba o sprawdzenie została wysłana.',error:'Nie udało się potwierdzić wysłania. Sprawdź zmianę przed ponowieniem.'},
 ru:{action:'Попросить проверить смену',reason:'Что нужно проверить?',submit:'Отправить руководителю',sent:'Запрос на проверку отправлен.',error:'Не удалось подтвердить отправку. Проверь статус смены перед повтором.'},
 uk:{action:'Попросити перевірити зміну',reason:'Що потрібно перевірити?',submit:'Надіслати керівнику',sent:'Запит на перевірку надіслано.',error:'Не вдалося підтвердити надсилання. Перевір стан зміни перед повтором.'},
 en:{action:'Request a shift review',reason:'What needs checking?',submit:'Send to foreman',sent:'Review requested.',error:'The request could not be confirmed. Check the shift before trying again.'},
} as const;
export const workerNfcReviewCopy=(language:string)=>copy[language.split('-')[0] as keyof typeof copy]??copy.en;

export function WorkerNfcReviewRequest({organizationId,worksiteId,shiftId,revision,onClose}:{
 organizationId:string;worksiteId:string;shiftId:string;revision:number;onClose:()=>void;
}){
 const {t,i18n}=useTranslation(),c=workerNfcReviewCopy(i18n.resolvedLanguage||i18n.language);
 const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[outcome,setOutcome]=useState<'sent'|'error'>();
 const pending=useRef(false),id=useRef<string>(crypto.randomUUID());
 const value=reason.trim(),valid=value.length>=2&&value.length<=500&&!/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(value);
 async function submit(){
  if(!valid||pending.current||outcome==='sent')return;
  pending.current=true;setBusy(true);setOutcome(undefined);
  try{
   const result=await factoryHoursCall(organizationId,'worker-request-review',{worksiteId,id:shiftId,revision,operationId:id.current,reason:value}) as {id?:string;revision?:number;state?:string};
   if(result?.id!==shiftId||result.revision!==revision+1||result.state!=='needs-review')throw Error('uncertain');
   setOutcome('sent');window.dispatchEvent(new Event('timeax-timecards-changed'));
  }catch{setOutcome('error')}
  finally{pending.current=false;setBusy(false)}
 }
 return <form className="auth-form" onSubmit={e=>{e.preventDefault();void submit()}}>
  <label className="field-label">{c.reason}<input value={reason} autoFocus minLength={2} maxLength={500} required disabled={busy||outcome==='sent'} onChange={e=>{id.current=crypto.randomUUID();setReason(e.target.value);setOutcome(undefined)}}/></label>
  <div className="form-actions"><button type="submit" className="button button--primary" disabled={!valid||busy||outcome==='sent'}>{c.submit}</button><button type="button" className="button button--outline" disabled={busy} onClick={onClose}>{t('common.cancel')}</button></div>
  {outcome&&<p role={outcome==='sent'?'status':'alert'}>{outcome==='sent'?c.sent:c.error}</p>}
 </form>;
}
