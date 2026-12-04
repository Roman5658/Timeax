import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {timecardCall,type WorkerReviewRequest} from './timecards';
import {workerEditCopy} from './WorkerShiftEdit';

const text={
 ru:{pending:'На проверке',waiting:'Агентство предложило правку',disputed:'Оспорено, ждём агентство',rejected:'Отклонено',accept:'Принять правку',dispute:'Оспорить',reason:'Причина оспаривания',comment:'Комментарий агентства',error:'Не удалось сохранить решение. Возможно, смена ещё не закончилась или запись уже изменилась. Обновите страницу.',notCounted:'Эти часы пока не входят в табель и зарплату.',edit:'Изменить часы',send:'Отправить работнику',future:'Часы за будущую дату уйдут агентству на проверку.'},
 pl:{pending:'Do weryfikacji',waiting:'Agencja zaproponowała zmianę',disputed:'Zgłoszono sprzeciw',rejected:'Odrzucono',accept:'Zaakceptuj zmianę',dispute:'Zgłoś sprzeciw',reason:'Powód sprzeciwu',comment:'Komentarz agencji',error:'Nie udało się zapisać decyzji. Zmiana mogła się jeszcze nie zakończyć lub wpis został już zmieniony. Odśwież stronę.',notCounted:'Tych godzin nie ma jeszcze w ewidencji ani w rozliczeniu.',edit:'Zmień godziny',send:'Wyślij pracownikowi',future:'Godziny na przyszłą datę trafią do weryfikacji przez agencję.'},
 uk:{pending:'На перевірці',waiting:'Агенція запропонувала правку',disputed:'Оскаржено, чекаємо на агенцію',rejected:'Відхилено',accept:'Прийняти правку',dispute:'Оскаржити',reason:'Причина оскарження',comment:'Коментар агенції',error:'Не вдалося зберегти рішення. Можливо, зміна ще не завершилася або запис уже змінено. Оновіть сторінку.',notCounted:'Ці години ще не враховано в табелі та оплаті.',edit:'Змінити години',send:'Надіслати працівнику',future:'Години на майбутню дату надійдуть агенції на перевірку.'},
 en:{pending:'Under review',waiting:'Agency proposed a correction',disputed:'Disputed, waiting for the agency',rejected:'Rejected',accept:'Accept correction',dispute:'Dispute',reason:'Reason for dispute',comment:'Agency comment',error:'Could not save the decision. The shift may not have ended or the entry has changed. Refresh and try again.',notCounted:'These hours are not yet included in the timesheet or pay.',edit:'Edit hours',send:'Send to worker',future:'Hours for a future date will be sent to the agency for review.'},
};
export function reviewCopy(language:string|undefined){return text[(language??'en').split('-')[0] as keyof typeof text]??text.en;}
export function WorkerReviewRequests({organizationId,requests}:{organizationId:string;requests:WorkerReviewRequest[]}){
 const {i18n}=useTranslation(),c=reviewCopy(i18n.resolvedLanguage),[draft,D]=useState<string>(),[reason,R]=useState(''),[busy,B]=useState<string>(),[error,E]=useState<string>();
 async function decide(r:WorkerReviewRequest,dispute:boolean){
  if(busy||!r.proposalRevision)return;
  B(r.id);E(undefined);
  try{
   const v=await timecardCall(organizationId,dispute?'earlier-dispute':'earlier-accept',{id:r.id,proposalRevision:r.proposalRevision,...(dispute?{disputeComment:reason.trim()}: {})}) as {id?:string;state?:string};
   if(v.id!==r.id||v.state!==(dispute?'disputed':'approved'))throw Error();
   D(undefined);R('');window.dispatchEvent(new Event('timeax-timecards-changed'));
  }catch{E(r.id)}finally{B(undefined)}
 }
 return <>{requests.map(r=><article key={r.id} className="notice-box">
  <strong>{r.day} · {r.startTime}–{r.endTime}</strong> <span className="status-pill">{r.state==='rejected'?c.rejected:r.workerResponse==='waiting'?c.waiting:r.workerResponse==='disputed'?c.disputed:c.pending}</span>
  <p>{r.targetShiftId?workerEditCopy(i18n.resolvedLanguage).kept:c.notCounted}</p>
  {r.proposal&&<p><strong>{r.proposal.startTime}–{r.proposal.endTime}</strong> · {c.comment}: {r.reviewComment}</p>}
  {r.state==='pending'&&r.workerResponse==='waiting'&&<div className="form-actions">
   <button type="button" className="button button--primary button--small" disabled={!!busy} onClick={()=>void decide(r,false)}>{c.accept}</button>
   <button type="button" className="button button--outline button--small" disabled={!!busy} onClick={()=>{D(r.id);R('')}}>{c.dispute}</button>
  </div>}
  {draft===r.id&&r.state==='pending'&&r.workerResponse==='waiting'&&<form className="auth-form" onSubmit={e=>{e.preventDefault();void decide(r,true)}}>
   <label className="field-label">{c.reason}<textarea required minLength={2} maxLength={500} value={reason} onChange={e=>R(e.target.value)}/></label>
   <button type="submit" className="button button--outline button--small" disabled={!!busy||reason.trim().length<2}>{c.dispute}</button>
  </form>}
  {error===r.id&&<p role="alert">{c.error}</p>}
 </article>)}</>;
}
