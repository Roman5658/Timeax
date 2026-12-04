import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {useLocation} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {bellTarget,useBellAnchor,type BellPreview} from './notification-navigation';
import {timecardCall,type ShiftData} from './timecards';
import {reviewCopy} from './WorkerReviewRequests';
import {useMemberNames} from './MemberNames';
import {InboxPagination} from './InboxControls';
import {inboxPage,inboxPageSize} from './inbox';
import {groupShiftReviews,shiftReviewDay,type ShiftReviewState} from './shift-review';

export type Notice={id:string;source:'internal'|'factory';workerId:string;day:string;submittedAt:string;read:boolean};
export type Request={id:string;targetShiftId?:string|null;workerId:string;day:string;startTime:string;endTime:string;site:string;submittedAt:string;state:'pending'|'approved'|'rejected';original?:ShiftData;workerResponse?:'waiting'|'accepted'|'disputed'|null;proposalRevision?:number;proposal?:ShiftData|null;reviewComment?:string|null;disputeComment?:string|null};
export type Feed={notices:Notice[];unread:number;requests:Request[];pending:number};
const id=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const day=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v);
const clock=(v:unknown)=>typeof v==='string'&&/^\d{2}:\d{2}$/.test(v);
function count(n:number){return Number.isSafeInteger(n)&&n>=0}
const copy={
 en:['Backdated shifts','Worker entered hours for an earlier date. Please review.','Shifts awaiting review','Approve hours','Reject request','Approved','Rejected','Could not complete this action. Refresh and try again.','Submitted','Confirm this shift for the timesheet?','Reject these hours?'],
 ru:['Смены задним числом','Работник внёс часы задним числом. Обратите внимание.','Смены на подтверждение','Подтвердить часы','Отклонить заявку','Подтверждено','Отклонено','Не удалось выполнить действие. Обновите страницу и попробуйте снова.','Внесено','Подтвердить эту смену и добавить её в табель?','Отклонить эти часы?'],
 pl:['Zmiany wpisane wstecz','Pracownik wpisał godziny wstecz. Sprawdź wpis.','Zmiany do weryfikacji','Zatwierdź godziny','Odrzuć zgłoszenie','Zatwierdzono','Odrzucono','Nie udało się wykonać działania. Odśwież stronę i spróbuj ponownie.','Wpisano','Zatwierdzić zmianę i dodać ją do ewidencji?','Odrzucić te godziny?'],
 uk:['Зміни заднім числом','Працівник вніс години заднім числом. Зверніть увагу.','Зміни на підтвердження','Підтвердити години','Відхилити заявку','Підтверджено','Відхилено','Не вдалося виконати дію. Оновіть сторінку та спробуйте знову.','Внесено','Підтвердити зміну та додати її до табеля?','Відхилити ці години?'],
};
const reviewReasons={
 en:{past:'The worker entered hours for an earlier date.',tomorrow:'The worker entered hours for tomorrow.',future:'The worker entered hours for a future date.',same:'The worker entered hours for the same day.'},
 ru:{past:'Работник записал часы задним числом.',tomorrow:'Работник записал часы на завтра.',future:'Работник записал часы на будущую дату.',same:'Работник записал часы за день подачи.'},
 pl:{past:'Pracownik wpisał godziny wstecz.',tomorrow:'Pracownik wpisał godziny na jutro.',future:'Pracownik wpisał godziny na przyszłą datę.',same:'Pracownik wpisał godziny za dzień zgłoszenia.'},
 uk:{past:'Працівник записав години заднім числом.',tomorrow:'Працівник записав години на завтра.',future:'Працівник записав години на майбутню дату.',same:'Працівник записав години за день подання.'},
};
export function reviewReason(language:string|undefined,day:string,submittedAt:string,targetShiftId?:string|null){
 const lang=(language??'en').split('-')[0] as keyof typeof reviewReasons;
 if(targetShiftId)return ({en:'The worker requested a correction to saved hours.',pl:'Pracownik prosi o korektę zapisanych godzin.',ru:'Работник попросил исправить записанные часы.',uk:'Працівник просить виправити записані години.'})[lang]??'The worker requested a correction to saved hours.';
 return (reviewReasons[lang]??reviewReasons.en)[shiftReviewDay(day,submittedAt)];
}
export function useBackdatedShifts(organizationId:string|undefined,poll=true){
 const [data,setData]=useState<{org:string;feed:Feed}>(),[version,setVersion]=useState(0);
 const refresh=useCallback(()=>setVersion(n=>n+1),[]);
 useEffect(()=>{
  if(!organizationId||!poll)return;
  const c=new AbortController();
  void Promise.all(['backdated-list','earlier-list'].map(action=>timecardCall(organizationId,action,undefined,c.signal))).then(([n,r])=>{
   const a=n as {entries:Notice[];unread:number},b=r as {entries:Request[];pending:number};
   const common=(e:Notice|Request)=>id(e?.id)&&id(e.workerId)&&day(e.day)&&Number.isFinite(Date.parse(e.submittedAt));
   if(!count(a?.unread)||!count(b?.pending)||!Array.isArray(a.entries)||a.entries.length>50||!Array.isArray(b.entries)||b.entries.length>50||
    !a.entries.every(e=>common(e)&&['internal','factory'].includes(e.source)&&typeof e.read==='boolean')||
    !b.entries.every(e=>common(e)&&typeof e.site==='string'&&clock(e.startTime)&&clock(e.endTime)&&['pending','approved','rejected'].includes(e.state)))throw Error();
   if(!c.signal.aborted)setData({org:organizationId,feed:{notices:a.entries,unread:a.unread,requests:b.entries,pending:b.pending}});
  }).catch(()=>{if(!c.signal.aborted)setData(undefined)});
  return()=>c.abort();
 },[organizationId,version,poll]);
 useEffect(()=>{
  if(!organizationId||!poll)return;
  const wake=()=>{if(!document.hidden)refresh()};
  window.addEventListener('focus',wake);const timer=window.setInterval(wake,30000);
  return()=>{window.removeEventListener('focus',wake);window.clearInterval(timer)};
 },[organizationId,refresh,poll]);
 return {feed:data?.org===organizationId?data?.feed:undefined,refresh};
}
export function agencyShiftPreviews(feed:Feed|undefined,language:string|undefined):BellPreview[]{
 if(!feed)return [];
 const lang=(language??'en').split('-')[0] as keyof typeof copy,c=copy[lang]??copy.en;
 return [...feed.requests.filter(e=>e.state==='pending').map(e=>({anchor:'earlier-shift-'+e.id,title:c[2],summary:reviewReason(language,e.day,e.submittedAt,e.targetShiftId)+' '+e.site+' · '+e.day+' · '+e.startTime+'–'+e.endTime,at:e.submittedAt,unread:e.state==='pending'})),
  ...feed.notices.map(e=>({anchor:'backdated-'+e.source+'-'+e.id,title:c[0],summary:c[1]+' · '+e.day,at:e.submittedAt,unread:!e.read}))];
}
const sectionCopy={
 en:{pending:'Shifts awaiting review',approved:'Approved shifts',rejected:'Rejected shifts',empty:'No shifts in this list.',history:'History shows up to 50 of the most recent decisions.'},
 ru:{pending:'Смены на подтверждение',approved:'Подтверждённые смены',rejected:'Отклонённые смены',empty:'В этом списке пока нет смен.',history:'В истории показываются до 50 последних решений.'},
 pl:{pending:'Zmiany do zatwierdzenia',approved:'Zatwierdzone zmiany',rejected:'Odrzucone zmiany',empty:'Brak zmian na tej liście.',history:'Historia obejmuje do 50 ostatnich decyzji.'},
 uk:{pending:'Зміни на підтвердження',approved:'Підтверджені зміни',rejected:'Відхилені зміни',empty:'У цьому списку поки немає змін.',history:'В історії показано до 50 останніх рішень.'},
};
export function AgencyBackdatedShifts({organizationId,feed,refresh}:{organizationId:string;feed:Feed;refresh:()=>void}){
 useBellAnchor(true);
 const {i18n,t}=useTranslation(),lang=(i18n.resolvedLanguage??'en').split('-')[0] as keyof typeof copy,c=copy[lang]??copy.en,w=sectionCopy[lang]??sectionCopy.en;
 const {hash,key}=useLocation(),lastLink=useRef('');
 const [pages,P]=useState<Record<ShiftReviewState,number>>({pending:0,approved:0,rejected:0});
 const [detailVersion,V]=useState(0),[details,D]=useState<Request[]>(),[editing,S]=useState<{id:string;start:string;end:string;comment:string}>();
 const review=reviewCopy(i18n.resolvedLanguage),hasRequests=feed.requests.length>0;
 useEffect(()=>{
  if(!hasRequests)return;
  const control=new AbortController();
  void timecardCall(organizationId,'earlier-list',undefined,control.signal).then(v=>{
   const rows=(v as {entries?:Request[]})?.entries;
   if(!Array.isArray(rows)||rows.length>50||rows.some(r=>!id(r?.id)))return;
   if(!control.signal.aborted)D(rows);
  }).catch(()=>{if(!control.signal.aborted)D(undefined)});
  return()=>control.abort();
 },[organizationId,detailVersion,hasRequests,feed.requests]);
 const groups=useMemo(()=>{
  const byId=new Map(details?.map(r=>[r.id,r]));
  return groupShiftReviews(feed.requests.map(r=>({...r,...byId.get(r.id),state:r.state})));
 },[feed.requests,details]);
 useEffect(()=>{
  if(lastLink.current===key)return;
  const anchor=bellTarget(hash);
  if(!anchor?.startsWith('earlier-shift-'))return;
  for(const state of ['pending','approved','rejected'] as const){
   const position=groups[state].findIndex(e=>'earlier-shift-'+e.id===anchor);
   if(position<0)continue;
   lastLink.current=key;P(previous=>({...previous,[state]:Math.floor(position/inboxPageSize)}));break;
  }
 },[groups,hash,key]);
 const {label}=useMemberNames(organizationId),[busy,B]=useState(false),[error,E]=useState(false);
 const when=new Intl.DateTimeFormat(i18n.resolvedLanguage,{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Warsaw'});
 async function action(kind:string,input:{id:string;[key:string]:unknown},expected:string){
  if(busy)return;B(true);E(false);
  try{
   const r=await timecardCall(organizationId,kind,input) as {id?:string;state?:string};
   if(r?.state!==expected||r?.id!==input.id)throw Error();
   S(undefined);V(n=>n+1);refresh();
  }catch{E(true)}finally{B(false)}
 }
 if(!feed.requests.length)return null;
 return <div className="agency-shift-reviews">
  {(['pending','approved','rejected'] as const).map(state=>{
   if(state==='rejected'&&!groups.rejected.length)return null;
   const current=inboxPage(groups[state],pages[state]);
   return <section key={state} className="dashboard-panel agency-worker-group agency-shift-review" data-review-state={state} aria-label={w[state]}>
    <h2>{w[state]}{current.rows.length>0&&<small> ({state==='pending'?feed.pending:groups[state].length})</small>}</h2>
    {current.rows.length>0?<ul>{current.rows.map(e=><li key={e.id} id={'earlier-shift-'+e.id} tabIndex={-1}>
     <div><strong>{label(e.workerId)}</strong><p>{reviewReason(i18n.resolvedLanguage,e.day,e.submittedAt,e.targetShiftId)}</p><p>{e.site} · {e.day} · {e.startTime}–{e.endTime}</p><p>{c[8]}: {when.format(new Date(e.submittedAt))}</p></div>
     {e.workerResponse==='waiting'&&<p>{review.waiting}: {e.proposal?.startTime}–{e.proposal?.endTime} · {e.reviewComment}</p>}
     {e.workerResponse==='disputed'&&<p>{review.disputed}: {e.disputeComment}</p>}
     {state==='pending'&&editing?.id===e.id&&e.original&&<form className="auth-form" onSubmit={event=>{
      event.preventDefault();const original=e.original;if(!original||editing.comment.trim().length<2)return;
      void action('earlier-edit',{id:e.id,proposalRevision:e.proposalRevision??0,reviewComment:editing.comment.trim(),
       draft:{operationId:crypto.randomUUID(),localDate:e.day,startTime:editing.start,endTime:editing.end,
        breakStatus:original.breakStatus,breakMinutes:original.breakMinutes,breakTreatment:original.breakTreatment,comment:original.comment}},'waiting');
     }}>
      <label className="field-label">{t('workflow.fields.start')}<input type="time" required value={editing.start} onChange={event=>S({...editing,start:event.target.value})}/></label>
      <label className="field-label">{t('workflow.fields.end')}<input type="time" required value={editing.end} onChange={event=>S({...editing,end:event.target.value})}/></label>
      <label className="field-label">{review.comment}<textarea required minLength={2} maxLength={500} value={editing.comment} onChange={event=>S({...editing,comment:event.target.value})}/></label>
      <button className="button button--primary button--small" disabled={busy||editing.comment.trim().length<2} type="submit">{review.send}</button>
     </form>}
     {state==='pending'&&<div className="form-actions team-template-tools">
      <button type="button" className="button button--primary button--small" disabled={busy||e.workerResponse==='waiting'} onClick={()=>{if(window.confirm(c[9]))void action('earlier-approve',{id:e.id},'approved')}}>{c[3]}</button>
      <button type="button" className="button button--outline button--small" disabled={busy} onClick={()=>{if(window.confirm(c[10]))void action('earlier-reject',{id:e.id},'rejected')}}>{c[4]}</button>
      {e.original&&<button type="button" className="button button--outline button--small" disabled={busy} onClick={()=>S(editing?.id===e.id?undefined:{id:e.id,start:e.proposal?.startTime??e.startTime,end:e.proposal?.endTime??e.endTime,comment:''})}>{review.edit}</button>}
     </div>}
    </li>)}</ul>:<p>{w.empty}</p>}
    {state==='pending'&&error&&<p role="alert">{c[7]}</p>}
    <InboxPagination page={current.page} pages={current.pages} onPage={page=>P(previous=>({...previous,[state]:page}))}/>
   </section>;
  })}
  {groups.approved.length+groups.rejected.length>=50&&<p className="muted-copy">{w.history}</p>}
 </div>;
}
