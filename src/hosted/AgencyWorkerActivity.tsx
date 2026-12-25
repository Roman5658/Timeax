import {confirmedShiftCancellation,staffCancelCopy,StaffShiftCancel} from './StaffShiftCancel';
import {useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {factoryHoursCall,type FactoryHoursContext} from './factory-timecards';
import {useWorkerAbsencePage} from './worker-absence-page';
import {minutesLabel,timecardCall,type TimecardContext} from './timecards';
import {linkedActivityWageRows,recordedActivityMinutes,selectInternalWorkerShifts,selectReceivedWorkerShifts,type ActivityShift,type WorkerActivityScope} from './agency-worker-activity';
import {loadPayEstimateSettings} from './pay-estimate-settings';
import {applicableEstimate,warsawEstimateMonth} from './worker-pay-estimate-form';
import {agencyPayEstimates} from './agency-pay-estimate';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {WorkerPayEstimateSettings} from './WorkerPayEstimateSettings';
import {payEstimateCopy} from './pay-estimate-copy';
import './agency-worker-activity.css';

const copy={
 en:{internal:'Hours · internal sites',factory:'Hours · connected factories',absences:'Reported absences',noneHours:'No shifts recorded in this section.',noneAbsences:'No absences reported.',paid:'Paid hours',shifts:'Shifts',cancelled:'Cancelled',reported:'Reported',unavailable:'This section is unavailable.',loading:'Loading…',again:'Retry',more:'Show more',noHistory:'Hours and absence history are not available for this account.'},
 pl:{internal:'Godziny · zakłady wewnętrzne',factory:'Godziny · podłączone zakłady',absences:'Zgłoszone nieobecności',noneHours:'Brak zmian w tej sekcji.',noneAbsences:'Nie zgłoszono nieobecności.',paid:'Płatne godziny',shifts:'Zmiany',cancelled:'Anulowane',reported:'Zgłoszone',unavailable:'Ta sekcja jest niedostępna.',loading:'Wczytywanie…',again:'Spróbuj ponownie',more:'Pokaż więcej',noHistory:'Historia godzin i nieobecności jest niedostępna dla tego konta.'},
 ru:{internal:'Часы · внутренние производства',factory:'Часы · подключённые заводы',absences:'Сообщения об отсутствии',noneHours:'В этом разделе нет записанных смен.',noneAbsences:'Об отсутствии не сообщалось.',paid:'Часы к оплате',shifts:'Смены',cancelled:'Отменено',reported:'Сообщено',unavailable:'Этот раздел недоступен.',loading:'Загрузка…',again:'Повторить',more:'Показать ещё',noHistory:'История часов и отсутствий недоступна для этого аккаунта.'},
 uk:{internal:'Години · внутрішні виробництва',factory:'Години · підключені заводи',absences:'Повідомлення про відсутність',noneHours:'У цьому розділі немає записаних змін.',noneAbsences:'Про відсутність не повідомляли.',paid:'Години до оплати',shifts:'Зміни',cancelled:'Скасовано',reported:'Повідомлено',unavailable:'Цей розділ недоступний.',loading:'Завантаження…',again:'Спробувати ще раз',more:'Показати ще',noHistory:'Історія годин і відсутностей недоступна для цього облікового запису.'},
};
const statusCopy={
 en:{live:'Not sent by factory',expected:'Expected checkout'},
 pl:{live:'Zakład jeszcze nie wysłał wpisu',expected:'Przewidywane zakończenie'},
 ru:{live:'Завод ещё не отправил смену',expected:'Ожидаемое окончание'},
 uk:{live:'Завод ще не надіслав зміну',expected:'Очікуване завершення'},
};
type Words=typeof copy.en;
type Load<T>=(scope:WorkerActivityScope,signal:AbortSignal,month?:string)=>Promise<T>;
type LoadState<T>={state:'loading'|'failed'}|{state:'ready';value:T};
type SharedActivitySource<T>={context?:T;loading:boolean;retry:()=>void};
const validMonth=/^20\d{2}-(0[1-9]|1[0-2])$/;
function readSharedHours<T>(context:T|undefined,loading:boolean,scope:WorkerActivityScope,select:(context:T,scope:WorkerActivityScope)=>ActivityShift[]):LoadState<ActivityShift[]>{
 if(!context)return {state:loading?'loading':'failed'};
 try{return {state:'ready',value:select(context,scope)}}
 catch{return {state:'failed'}}
}
const internal:Load<ReturnType<typeof selectInternalWorkerShifts>>=async(scope,signal,month)=>{
 if(!month)throw Error('invalid');
 const context=await timecardCall(scope.organizationId,'context-live',undefined,signal,month) as TimecardContext;
 if(context?.scopeMonth!==month)throw Error('unavailable');
 return selectInternalWorkerShifts(context,scope);
};
const factory:Load<ReturnType<typeof selectReceivedWorkerShifts>>=async(scope,signal,month)=>{
 if(!month)throw Error('invalid');
 const context=await factoryHoursCall(scope.organizationId,'context',undefined,signal,{month}) as FactoryHoursContext;
 if(context?.scopeMonth!==month)throw Error('unavailable');
 return selectReceivedWorkerShifts(context,scope);
};

function useActivity<T>({organizationId,membershipId,siteId}:WorkerActivityScope,enabled:boolean,load:Load<T>,month?:string){
 const [attempt,refresh]=useState(0);
 const retry=useCallback(()=>refresh(n=>n+1),[]);
 const key=[organizationId,membershipId,siteId,month,attempt].join('/');
 const [result,setResult]=useState<{key:string;data:LoadState<T>}>();
 useEffect(()=>{
  if(!enabled)return;
  const controller=new AbortController();
  const deadline=window.setTimeout(()=>{setResult({key,data:{state:'failed'}});controller.abort()},8500);
  void load({organizationId,membershipId,siteId},controller.signal,month).then(value=>{
   if(!controller.signal.aborted)setResult({key,data:{state:'ready',value}});
  }).catch(()=>{
   if(!controller.signal.aborted)setResult({key,data:{state:'failed'}});
  }).finally(()=>window.clearTimeout(deadline));
  return()=>{window.clearTimeout(deadline);controller.abort()};
 },[key,organizationId,membershipId,siteId,enabled,load,month]);
 return {result:result?.key===key?result.data:{state:'loading'} as const,retry};
}
const estimates:Load<Awaited<ReturnType<typeof loadPayEstimateSettings>>>=async(scope,signal)=>
 (await loadPayEstimateSettings(scope.organizationId,signal)).filter(r=>r.workerId===scope.membershipId);
const wageDetails={
 en:{unconfigured:'No hourly rate set for this month.',noHours:'No confirmed shifts for the selected month.',set:'Set rate',edit:'Edit rate',source:'Confirmed shifts'},
 ru:{unconfigured:'На этот месяц ставка не задана.',noHours:'Нет подтверждённых смен за этот месяц.',set:'Задать ставку',edit:'Изменить ставку',source:'Подтверждённые смены'},
 pl:{unconfigured:'Na ten miesiąc nie ustawiono stawki godzinowej.',noHours:'W tym miesiącu nie ma potwierdzonych zmian.',set:'Ustaw stawkę',edit:'Zmień stawkę',source:'Potwierdzone zmiany'},
 uk:{unconfigured:'На цей місяць ставки не задано.',noHours:'За цей місяць немає підтверджених змін.',set:'Встановити ставку',edit:'Змінити ставку',source:'Підтверджені зміни'},
};
function WageCard({scope,lang,month,rows,fullMonth,settings,feedback,onEditRate}:{
 scope:WorkerActivityScope;lang:keyof typeof wageDetails;month:string;rows?: ActivityShift[];fullMonth?:string;
 settings:ReturnType<typeof useActivity<Awaited<ReturnType<typeof loadPayEstimateSettings>>>>;
 feedback:ReactNode;onEditRate:()=>void;
}){
 const c=payEstimateCopy(lang),details=wageDetails[lang]??wageDetails.en;
 const number=new Intl.NumberFormat(lang,{style:'currency',currency:'PLN'});
 const source=settings.result.state==='ready'?settings.result.value:undefined;
 const rate=source&&applicableEstimate(source,scope.membershipId,month);
 const result=source&&rows?.length?agencyPayEstimates({rows:rows.map(r=>({membershipId:scope.membershipId,data:r.data}))},source,
  fullMonth).get(scope.membershipId)?.months[0]:undefined;
 const displayNet=result?.netCents!==undefined;
 const value=displayNet?result.netCents:result?.hourlyBaseCents;
 const money=(amount:number|undefined)=>amount===undefined?'—':number.format(amount/100);
 return <section className="agency-worker-activity__section agency-worker-activity__wages"><h3>{c.title}</h3>
  {!source?feedback:<>
   {!rate?<p>{details.unconfigured}</p>:<dl className="agency-worker-activity__summary">
    <div><dt>{c.rate} ({rate.basis==='gross'?'brutto':'netto'})</dt><dd>{money(rate.rateCents)} / h</dd></div>
    <div><dt>{displayNet||rate.basis==='net'?c.net:c.gross}</dt><dd>{money(value)}</dd></div>
   </dl>}
   <button type="button" className="button button--outline button--small" aria-haspopup="dialog" onClick={onEditRate}>{rate?details.edit:details.set}</button>
   {result&&result.status!=='direct-net'&&result.status!=='gross-with-deductions'?<p className="muted-copy">{c[result.status]}</p>:
    rate&&rows?.length===0?<p className="muted-copy">{details.noHours}</p>:rate&&!rows?<p className="muted-copy">{(copy[lang]??copy.en).unavailable}</p>:null}
  </>}
 </section>;
}
const shiftsPerPage=10;
const shiftPagerCopy={
 en:{previous:'Previous',next:'Next',page:'Page {current} of {total}'},
 pl:{previous:'Poprzednia',next:'Następna',page:'Strona {current} z {total}'},
 ru:{previous:'Назад',next:'Далее',page:'Страница {current} из {total}'},
 uk:{previous:'Назад',next:'Далі',page:'Сторінка {current} з {total}'}
};

function Hours({rows,labels,section,format,cancel}:{rows:ActivityShift[];labels:Words;section:string;format:(day:string)=>string;cancel:(row:ActivityShift)=>ReactNode}){
 const {t,i18n}=useTranslation();
 const lang=(i18n.resolvedLanguage??'en').split('-')[0] as keyof typeof statusCopy;
 const status=statusCopy[lang]??statusCopy.en,pager=shiftPagerCopy[lang]??shiftPagerCopy.en;
 const now=Date.now();
 const [selectedPage,setPage]=useState(0);
 const totalPages=Math.max(1,Math.ceil(rows.length/shiftsPerPage));
 const page=Math.min(selectedPage,totalPages-1);
 useEffect(()=>{setPage(n=>Math.min(n,totalPages-1))},[totalPages]);
 const offset=page*shiftsPerPage;
 if(!rows.length)return <p className="muted-copy">{labels.noneHours}</p>;
 return <>
  <dl className="agency-worker-activity__summary">
   <div><dt>{rows.some(r=>r.factoryState)?t('timecards.counted'):labels.paid}</dt><dd>{minutesLabel(rows.reduce((sum,row)=>sum+(row.factoryState?recordedActivityMinutes(row,now):row.data.paidMinutes),0))}</dd></div>
   <div><dt>{labels.shifts}</dt><dd>{rows.length}</dd></div>
  </dl>
  <ul className="agency-worker-activity__rows">{rows.slice(offset,offset+shiftsPerPage).map(row=><li key={row.id}>
   <div><strong><time dateTime={row.data.localDate}>{format(row.data.localDate)}</time></strong>{row.siteName&&<span>{row.siteName}</span>}
    {row.factoryState&&<span>{status.live} · {t('factoryHours.'+row.factoryState)}</span>}</div>
   <div><b>{row.factoryState&&row.tentative&&recordedActivityMinutes(row,now)===0?status.expected:minutesLabel(row.data.paidMinutes)}</b><span>{row.data.startTime}-{row.data.endTime}</span>{cancel(row)}</div>
  </li>)}</ul>
  {totalPages>1&&<nav className="form-actions" aria-label={section}>
   <button className="button button--outline button--small" type="button" disabled={page===0} onClick={()=>setPage(Math.max(0,page-1))}>{pager.previous}</button>
   <span role="status">{pager.page.replace('{current}',String(page+1)).replace('{total}',String(totalPages))}</span>
   <button className="button button--outline button--small" type="button" disabled={page===totalPages-1} onClick={()=>setPage(Math.min(totalPages-1,page+1))}>{pager.next}</button>
  </nav>}
 </>;
}
export function AgencyWorkerActivity({scope,timecardsEnabled,factoryHoursEnabled,factoryContext,factoryLoading=false,absencesEnabled,estimatesEnabled=false,
 sharedInternal,sharedFactory,initialMonth,onMonthChange}:{
 scope:WorkerActivityScope;timecardsEnabled:boolean;factoryHoursEnabled:boolean;factoryContext?:FactoryHoursContext;factoryLoading?:boolean;absencesEnabled:boolean;estimatesEnabled?:boolean;
 sharedInternal?:SharedActivitySource<TimecardContext>;sharedFactory?:SharedActivitySource<FactoryHoursContext>;initialMonth?:string;onMonthChange?:(month:string)=>void;
}){
 const {t,i18n}=useTranslation(),lang=(i18n.resolvedLanguage??'en').split('-')[0] as keyof typeof copy,labels=copy[lang]??copy.en;
 const displayDate=new Intl.DateTimeFormat(lang,{timeZone:'UTC',dateStyle:'medium'});
 const format=(day:string)=>displayDate.format(new Date(day+'T00:00:00Z'));
 const {organizationId,membershipId,siteId}=scope;
 const [editingRate,setEditingRate]=useState(false),[rateSaving,setRateSaving]=useState(false);
 const [localMonth,setMonth]=useState(()=>initialMonth&&validMonth.test(initialMonth)?initialMonth:warsawEstimateMonth());
 const month=onMonthChange&&initialMonth&&validMonth.test(initialMonth)?initialMonth:localMonth;

 const shiftsFallback=useActivity(scope,timecardsEnabled&&!sharedInternal,internal,month);
 const {context:internalContext,loading:internalLoading=false}=sharedInternal??{};
 const internalData=useMemo(()=>readSharedHours(internalContext?.scopeMonth===month?internalContext:undefined,internalLoading,{organizationId,membershipId,siteId},selectInternalWorkerShifts),
  [internalContext,internalLoading,organizationId,membershipId,siteId,month]);
 const shifts=sharedInternal?{result:internalData,retry:sharedInternal.retry}:shiftsFallback;
 const [reloadFactory,setReloadFactory]=useState(false);
 const receivedContext=sharedFactory?sharedFactory.context:factoryContext;
 const receivedLoading=sharedFactory?sharedFactory.loading:factoryLoading;
 const factoryFallback=useActivity(scope,factoryHoursEnabled&&!sharedFactory&&(reloadFactory||factoryContext?.scopeMonth!==month&&!factoryLoading),factory,month);
 const receivedData=useMemo(()=>readSharedHours(receivedContext?.scopeMonth===month?receivedContext:undefined,receivedLoading,{organizationId,membershipId,siteId},selectReceivedWorkerShifts),
  [receivedContext,receivedLoading,organizationId,membershipId,siteId,month]);
 const received=sharedFactory?{result:receivedData,retry:sharedFactory.retry}:{
  result:!reloadFactory&&(factoryContext?.scopeMonth===month||factoryLoading)?receivedData:factoryFallback.result,
  retry:()=>{setReloadFactory(true);factoryFallback.retry()},
 };
 // A month switch temporarily has no hours context; the independent absence
 // cursor must not reset or re-read until its real tenant/member/site changes.
 const absenceAdmin=useRef<{org:string;id?:string}>({org:organizationId});
 const knownAdmin=internalContext?.organizationId===organizationId?internalContext.membershipId:receivedContext?.organizationId===organizationId?receivedContext.membershipId:undefined;
 if(absenceAdmin.current.org!==organizationId||knownAdmin&&absenceAdmin.current.id!==knownAdmin)absenceAdmin.current={org:organizationId,id:knownAdmin};
 const reports=useWorkerAbsencePage(scope,absencesEnabled,absenceAdmin.current.id);
 const reportStatus={retry:reports.refresh,result:reports.page?{state:'ready' as const,value:reports.page.items}:{state:reports.error?'failed' as const:'loading' as const}};
 const pay=useActivity(scope,estimatesEnabled,estimates);
 const [cancelNotice,setCancelNotice]=useState(false),[cancelling,setCancelling]=useState<string>();
 const internalRows=shifts.result.state==='ready'?shifts.result.value:undefined;
 const factoryRows=received.result.state==='ready'?received.result.value:undefined;
 const monthRows=(rows:ActivityShift[]|undefined)=>rows?.filter(row=>row.data.localDate.startsWith(month+'-'));
 const internalMonthRows=monthRows(internalRows),factoryMonthRows=monthRows(factoryRows);
 const estimateRows=(timecardsEnabled&&!internalMonthRows||factoryHoursEnabled&&!factoryMonthRows||!timecardsEnabled&&!factoryHoursEnabled)
  ?undefined:linkedActivityWageRows(internalMonthRows??[],factoryMonthRows??[]);
 const {retry:refreshPay}=pay;
 useEffect(()=>{if(!estimatesEnabled)return;window.addEventListener('timeax-pay-estimate-settings-changed',refreshPay);
  return()=>window.removeEventListener('timeax-pay-estimate-settings-changed',refreshPay)
 },[estimatesEnabled,refreshPay]);
 const absencePager=shiftPagerCopy[lang]??shiftPagerCopy.en;
 function feedback({result,retry}:{result:LoadState<unknown>;retry:()=>void}){
  return result.state==='loading'?<p role="status">{labels.loading}</p>:result.state==='failed'?<div className="agency-worker-status">
   <p role="alert">{labels.unavailable}</p><button className="button button--outline button--small" type="button" onClick={retry}>{labels.again}</button>
  </div>:null;
 }
 if(!timecardsEnabled&&!factoryHoursEnabled&&!absencesEnabled&&!estimatesEnabled)return <p>{labels.noHistory}</p>;
 return <div className="agency-worker-activity">
  {(timecardsEnabled||factoryHoursEnabled||estimatesEnabled)&&<label className="field-label">{t('exports.periodMonth')}
   <input type="month" min="2000-01" max="2099-12" value={month} onChange={e=>{if(validMonth.test(e.target.value)){setMonth(e.target.value);onMonthChange?.(e.target.value)}}}/>
  </label>}
  {estimatesEnabled&&<WageCard scope={scope} lang={lang} month={month} rows={estimateRows}
   fullMonth={!siteId&&!factoryHoursEnabled?month:undefined} settings={pay} feedback={feedback(pay)} onEditRate={()=>setEditingRate(true)}/>}
  {editingRate&&estimatesEnabled&&pay.result.state==='ready'&&<AgencyBookDrawer centered
   title={(wageDetails[lang]??wageDetails.en).edit} closeLabel={t('timecards.close')} busy={rateSaving} onClose={()=>setEditingRate(false)}>
   <WorkerPayEstimateSettings key={organizationId+':'+membershipId+':'+month} organizationId={organizationId} workerId={membershipId}
    initialMonth={month} initialSettings={pay.result.value} onSaving={setRateSaving} onSaved={()=>setEditingRate(false)}/>
  </AgencyBookDrawer>}
  {cancelNotice&&<p role="status">{staffCancelCopy(lang).saved}</p>}
  {([[timecardsEnabled,labels.internal,shifts,internalMonthRows],[factoryHoursEnabled,labels.factory,received,factoryMonthRows]] as const).map(([enabled,label,source,rows],index)=>enabled&&
   <section key={label} className="agency-worker-activity__section"><h3>{label}</h3>
    {rows?<Hours key={JSON.stringify([organizationId,membershipId,siteId,month,index])} labels={labels} section={label} format={format} rows={rows} cancel={row=>row.cancelSite&&
       <StaffShiftCancel id={row.id} worksiteId={row.cancelSite} revision={row.revision} key={row.id+':'+row.revision}
        disabled={!!cancelling&&cancelling!==row.id} onBusy={busy=>setCancelling(busy?row.id:undefined)}
        onCancel={async body=>{
         setCancelNotice(false);
         await confirmedShiftCancellation(value=>index===0?timecardCall(organizationId,'staff-cancel',value,AbortSignal.timeout(12000)):
          factoryHoursCall(organizationId,'staff-cancel',value,AbortSignal.timeout(12000)),body);
         setCancelNotice(true);source.retry();
        }}/>}/>:feedback(source)}
   </section>)}
  {absencesEnabled&&<section className="agency-worker-activity__section">
   <h3>{labels.absences}</h3>
   {reportStatus.result.state!=='ready'?feedback(reportStatus):!reportStatus.result.value?.length?<p className="muted-copy">{labels.noneAbsences}</p>:<>
    <ul className="agency-worker-activity__rows">{reportStatus.result.value.map(row=><li key={row.id}>
     <div><strong><time dateTime={row.dateFrom}>{format(row.dateFrom)}</time>{row.dateFrom!==row.dateTo&&<> – <time dateTime={row.dateTo}>{format(row.dateTo)}</time></>}</strong>{row.siteName&&<span>{row.siteName}</span>}</div>
     <span>{row.state==='cancelled'?labels.cancelled:labels.reported}</span>
    </li>)}</ul>
   </>}
   {(reports.hasPrevious||reports.page?.next)&&<nav className="form-actions" aria-label={labels.absences}>
    <button className="button button--outline button--small" type="button" disabled={!reports.hasPrevious} onClick={reports.previous}>{absencePager.previous}</button>
    <button className="button button--outline button--small" type="button" disabled={!reports.page?.next} onClick={reports.next}>{absencePager.next}</button>
   </nav>}
  </section>}
 </div>;
}
