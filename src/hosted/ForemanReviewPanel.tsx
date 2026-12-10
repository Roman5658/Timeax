import {useEffect,useId,useRef,useState} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {X} from 'lucide-react';
import {factoryHoursCall,parseFactoryHours,type FactoryHoursContext} from './factory-timecards';
import {useMemberNames} from './MemberNames';
import type {WorkspaceAccess} from './workspace-access';
import {foremanMayConfirmReview,foremanPlannedCorrection,foremanReviewPath,foremanReviewQueue,reviewRequestOpen,reviewTarget,type ForemanReviewRow} from './foreman-review-queue';
import {ForemanShiftInlineEditor} from './ForemanShiftInlineEditor';
import './foreman-review.css';

const words={
 pl:{empty:'Brak zmian do sprawdzenia.',all:'Zobacz wszystkie',request:'Wiadomość pracownika',planned:'Planowana godzina zakończenia. Zapis nie trafi do rozliczenia przed potwierdzeniem faktycznych godzin.',notFinished:'Faktyczne godziny możesz potwierdzić po zakończeniu zmiany.',confirm:'Potwierdź faktyczne godziny',decline:'Odrzuć prośbę',reason:'Powód dla pracownika',kept:'Godziny nie zostaną zmienione ani usunięte.',saved:'Zapisano.',draft:'Zapisano planowane godziny. Po zakończeniu zmiany wróć, by potwierdzić faktyczny koniec.',rejected:'Odrzucono prośbę. Godziny pozostały bez zmian.',uncertain:'Nie udało się potwierdzić zapisu. Sprawdź najnowszy stan przed ponowieniem.',notPending:'Ta zmiana nie czeka już na sprawdzenie.'},
 en:{empty:'No shifts awaiting review.',all:'View all',request:'Worker message',planned:'Estimated end time. The entry is not payable until actual hours are confirmed.',notFinished:'You can confirm the actual hours after the shift ends.',confirm:'Confirm actual hours',decline:'Decline request',reason:'Reason for the worker',kept:'Recorded hours will not change or be deleted.',saved:'Saved.',draft:'Planned hours saved. Return after the shift to confirm the actual end.',rejected:'Request declined. Recorded hours are unchanged.',uncertain:'Could not confirm the save. Check the latest entry before retrying.',notPending:'This shift is no longer awaiting review.'},
 ru:{empty:'Нет смен на проверке.',all:'Все смены на проверке',request:'Сообщение работника',planned:'Это плановое окончание. Смена не попадёт в расчёт до подтверждения фактического времени.',notFinished:'Фактические часы можно подтвердить после окончания смены.',confirm:'Подтвердить фактические часы',decline:'Отклонить запрос',reason:'Причина для работника',kept:'Записанные часы не изменятся и не удалятся.',saved:'Сохранено.',draft:'Плановые часы сохранены. После смены вернись, чтобы подтвердить фактическое окончание.',rejected:'Запрос отклонён. Записанные часы не изменились.',uncertain:'Не удалось подтвердить сохранение. Проверь актуальную запись перед повтором.',notPending:'Эта смена больше не ждёт проверки.'},
 uk:{empty:'Немає змін на перевірці.',all:'Усі зміни на перевірці',request:'Повідомлення працівника',planned:'Це планове завершення. Зміна не потрапить до розрахунку, поки не підтвердять фактичний час.',notFinished:'Фактичні години можна підтвердити після завершення зміни.',confirm:'Підтвердити фактичні години',decline:'Відхилити запит',reason:'Причина для працівника',kept:'Записані години не зміняться і не видаляться.',saved:'Збережено.',draft:'Планові години збережено. Після зміни повернися, щоб підтвердити фактичне завершення.',rejected:'Запит відхилено. Записані години не змінилися.',uncertain:'Не вдалося підтвердити збереження. Перед повтором перевір актуальний запис.',notPending:'Ця зміна більше не очікує перевірки.'},
} as const;

export function ForemanReviewPanel({access,preview=false,initial,initialError=false}:{access:WorkspaceAccess;preview?:boolean;initial?:FactoryHoursContext;initialError?:boolean}){
 const {t,i18n}=useTranslation(),{hash,key:locationKey}=useLocation(),org=access.organization.id,member=access.membership.id;
 const copy=words[(i18n.resolvedLanguage??i18n.language??'pl').split('-')[0] as keyof typeof words]??words.pl;
 const {label}=useMemberNames(org);
 const [remote,setRemote]=useState<{status:string;value?:FactoryHoursContext}>(),[retry,setRetry]=useState(0),[busy,setBusy]=useState(false),[notice,N]=useState<{text:string;error?:boolean}>(),[opened,O]=useState<string>(),[closedHash,D]=useState<string>(),[now,setNow]=useState(Date.now);
 const pending=useRef(false),heading=useId();
 const target=!preview?reviewTarget(hash):undefined;
 const status=remote?.status??(initial?'ready':initialError?'unavailable':'checking');
 const context=remote?remote.value:initial;
 useEffect(()=>{if(preview&&initial)setRemote(undefined)},[preview,initial]);
 const rows=foremanReviewQueue(context,org,member);
 const chosen=rows.find(row=>row.shift.id===(opened??(closedHash===locationKey?undefined:target)));
 async function read(signal?:AbortSignal){
  const next=parseFactoryHours(await factoryHoursCall(org,'context',undefined,signal),org);
  if(next.role!=='team_leader'||next.membershipId!==member)throw Error('denied');
  return next;
 }
 useEffect(()=>{
  if(preview&&retry===0)return;
  const controller=new AbortController();
  setRemote({status:'checking'});
  void read(controller.signal).then(value=>{if(!controller.signal.aborted)setRemote({status:'ready',value})},error=>{
   if(!controller.signal.aborted)setRemote({status:['login','denied'].includes(error?.message)?error.message:'unavailable'});
  });
  return()=>controller.abort();
 },[org,member,preview,retry]);
 useEffect(()=>{
  const timer=window.setInterval(()=>{if(!document.hidden)setNow(Date.now())},10_000);
  return()=>window.clearInterval(timer);
 },[]);
 function close(){if(!pending.current){O(undefined);if(target)D(locationKey)}}
 async function mutate(row:ForemanReviewRow,kind:'correct'|'confirm'|'decline',draft?:Record<string,unknown>){
  const shift=row.shift,requested=reviewRequestOpen(shift);
  if(pending.current||shift.id!==chosen?.shift.id||shift.revision!==chosen.shift.revision||kind==='confirm'&&!foremanMayConfirmReview(shift)||kind==='decline'&&!requested)return;
  pending.current=true;setBusy(true);N(undefined);
  const fields={worksiteId:shift.worksite_id,id:shift.id,revision:shift.revision,operationId:crypto.randomUUID()};
  const action=kind==='decline'?'review-request-reject':kind==='correct'?(requested?'review-request-correct':'correct'):requested?'review-request-confirm':'review';
  const provisional=kind==='correct'&&draft?.allowProvisional===true;
  try{
   const body=kind==='correct'?{...draft,...fields,membershipId:shift.membership_id}:kind==='decline'?{...fields,reason:draft?.reason}:
    requested||shift.tentative?{...fields,confirmed:true}:fields;
   const receipt=await factoryHoursCall(org,action,body) as {id?:string;revision?:number;state?:string;tentative?:boolean;reviewRequestDeclined?:boolean};
   const expected=kind==='confirm'?'ready':provisional?'needs-review':'needs-confirmation';
   const stateValid=kind==='decline'?(receipt?.state==='ready'||receipt?.state===shift.state)&&receipt?.reviewRequestDeclined===true:receipt?.state===expected;
   if(receipt?.id!==shift.id||receipt?.revision!==shift.revision+1||!stateValid||kind==='correct'&&requested&&receipt.tentative!==provisional)throw Error('uncertain');
   N({text:provisional?copy.draft:kind==='decline'?copy.rejected:copy.saved});
   if(!provisional){O(undefined);if(target)D(locationKey)}
  }catch{N({text:copy.uncertain,error:true})}
  finally{
   try{const value=await read();setRemote({status:'ready',value});setNow(Date.now())}
   catch(e){setRemote({status:e instanceof Error&&['login','denied'].includes(e.message)?e.message:'unavailable'})}
   pending.current=false;setBusy(false);
   window.dispatchEvent(new Event('timeax-foreman-review-changed'));
   window.dispatchEvent(new Event('timeax-timecards-changed'));
  }
 }
 if(access.organization.kind!=='factory'||access.membership.role!=='team_leader')return null;
 return <section id="foreman-reviews" className="dashboard-panel foreman-review-queue" aria-labelledby={heading} aria-busy={busy||status==='checking'}>
  <header className="panel-heading"><h2 id={heading}>{t('nav.foremanReview')}{status==='ready'?' · '+rows.length:''}</h2>
   {preview&&<Link className="button button--outline button--small" to={foremanReviewPath(org)}>{copy.all}</Link>}</header>
  {notice&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}
  {status!=='ready'?<div><p role="status">{t('timecards.'+status)}</p>
   {status==='unavailable'&&<button type="button" className="button button--outline" onClick={()=>setRetry(r=>r+1)}>{t('timecards.refresh')}</button>}</div>:
   !rows.length?<p>{copy.empty}</p>:<ul>
    {(preview?rows.slice(0,6):rows).map(({shift,site,assignment})=><li key={shift.id} id={'factory-review-'+shift.id}>
     <span><strong>{label(shift.membership_id)}</strong><small>{site} · {assignment.agencyName}</small></span>
     <span>{shift.data.localDate}<small>{shift.data.startTime}–{shift.data.endTime}</small></span>
     <button type="button" className="button button--outline button--small" aria-haspopup="dialog" disabled={busy} onClick={()=>{N(undefined);O(shift.id)}}>{t('timecards.open')}</button>
    </li>)}
   </ul>}
  {target&&status==='ready'&&closedHash!==locationKey&&!chosen&&<p role="status">{copy.notPending}</p>}
  {chosen&&<ForemanReviewDialog key={chosen.shift.id} row={chosen} name={label(chosen.shift.membership_id)} busy={busy} now={now}
   notice={notice} words={copy} onClose={close} onChange={(kind,draft)=>void mutate(chosen,kind,draft)}/>}
 </section>;
}

type Words=typeof words[keyof typeof words];
function ForemanReviewDialog({row,name,busy,now,notice,words:copy,onClose,onChange}:{row:ForemanReviewRow;name:string;busy:boolean;now:number;notice?:{text:string;error?:boolean};words:Words;onClose:()=>void;onChange:(kind:'correct'|'confirm'|'decline',draft?:Record<string,unknown>)=>void}){
 const {t}=useTranslation(),[mode,M]=useState<'edit'|'decline'>(),[reason,R]=useState(''),popup=useRef<HTMLDialogElement>(null),title=useId();
 useEffect(()=>{if(notice&&!notice.error)M(undefined)},[notice]);
 const {shift,site,assignment}=row,canConfirm=foremanMayConfirmReview(shift,now),requested=reviewRequestOpen(shift);
 useEffect(()=>{
  const dialog=popup.current;if(!dialog)return;
  const opener=document.activeElement instanceof HTMLElement?document.activeElement:null;
  dialog.showModal();
  return()=>{if(dialog.open)dialog.close();if(opener?.isConnected&&opener.getClientRects().length)opener.focus()};
 },[]);
 return <dialog ref={popup} className="foreman-attendance-dialog foreman-review-dialog" aria-labelledby={title} onCancel={e=>{e.preventDefault();onClose()}}>
  <header className="foreman-attendance-dialog__header"><h2 id={title}>{name}</h2>
   <button type="button" className="icon-button" autoFocus aria-label={t('common.close')} disabled={busy} onClick={onClose}><X size={20} aria-hidden="true"/></button></header>
  <div className="foreman-attendance-dialog__body foreman-review-dialog__body">
   <p>{site} · {assignment.agencyName}</p>
   <p><strong>{shift.data.localDate} · {shift.data.startTime}–{shift.data.endTime}</strong></p>
   {shift.reviewRequest&&<p><strong>{copy.request}:</strong> {shift.reviewRequest}</p>}
   {notice&&<p role={notice.error?'alert':'status'}>{notice.text}</p>}
   {!canConfirm&&<p>{copy.notFinished}</p>}
   {mode==='edit'?<ForemanShiftInlineEditor key={shift.id+':'+shift.revision} shift={shift} name={name} assignment={assignment} busy={busy}
     lockDate={requested} allowPlannedEnd={foremanPlannedCorrection(shift)} plannedHint={copy.planned} onCancel={()=>M(undefined)}
     onSave={draft=>onChange('correct',draft)}/>:
    mode==='decline'?<form className="auth-form" onSubmit={event=>{event.preventDefault();if(!busy&&reason.trim().length>=2)onChange('decline',{reason:reason.trim()})}}>
     <p>{copy.kept}</p><label className="field-label">{copy.reason}<input value={reason} onChange={event=>R(event.target.value)} minLength={2} maxLength={500} required disabled={busy}/></label>
     <div className="form-actions"><button className="button button--primary" disabled={busy||reason.trim().length<2}>{copy.decline}</button>
      <button type="button" className="button button--outline" disabled={busy} onClick={()=>M(undefined)}>{t('common.cancel')}</button></div>
    </form>:<div className="form-actions">
     {canConfirm&&<button type="button" className="button button--primary" disabled={busy} onClick={()=>onChange('confirm')}>{copy.confirm}</button>}
     {(requested||shift.leaderCanCorrect)&&<button type="button" className="button button--outline" disabled={busy} onClick={()=>M('edit')}>{t('timecards.edit')}</button>}
     {requested&&<button type="button" className="button button--outline" disabled={busy} onClick={()=>{R('');M('decline')}}>{copy.decline}</button>}
    </div>}
  </div>
 </dialog>;
}
