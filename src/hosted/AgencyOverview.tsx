import {useEffect,useMemo,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Link} from 'react-router-dom';
import {Building2,ChevronLeft,ChevronRight,UsersRound} from 'lucide-react';
import {SubscriptionSummary} from './SubscriptionPreview';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import type {Request} from './AgencyBackdatedShifts';
import {useMemberNames} from './MemberNames';
import {useTeamHome} from './team-workflow';
import {factoryCall,parseSetupContext} from './factory-enrollment';
import {factoryHoursCall,parseFactoryHours} from './factory-timecards';
import {timecardCall,parseTimecards,minutesLabel} from './timecards';
import {autoRetryDelay,readWithRetry,TemporaryReadError} from './retry-read';
import {dropCachedRead,getCachedRead,readCacheKey,setCachedRead} from './read-cache';
import {agencyOverview,overviewDays,productionOverview,productionWorkerShifts} from './agency-overview';
import {warsawEstimateMonth} from './worker-pay-estimate-form';
import './agency-overview.css';

const words={
 en:['Productions','Workers','Hours','Absence days','To review','Unread messages','Internal','Connected','No productions yet.','No active workers.','Some information is still loading — retrying automatically.','Retry','Worker calendar','Close','Shift','Absence','Weekend','Planned shift','Hours to review','No entries','See all productions','See all workers','More','Workers assigned','Select a day to see its entries.','Open hours review','Open messages'],
 ru:['Производства','Работники','Часы','Дни отсутствия','На проверке','Непрочитанные сообщения','Внутреннее','Подключённое','Производств пока нет.','Нет активных работников.','Часть данных ещё загружается — повторяем автоматически.','Повторить','Календарь работника','Закрыть','Смена','Отсутствие','Суббота и воскресенье','Смена по графику','Часы на проверке','Нет записей','Все производства','Все работники','Показать ещё','Назначено работников','Выберите день, чтобы посмотреть записи.','Проверить часы','Открыть сообщения'],
 pl:['Zakłady','Pracownicy','Godziny','Dni nieobecności','Do sprawdzenia','Nieprzeczytane wiadomości','Wewnętrzny','Połączony','Nie ma jeszcze zakładów.','Brak aktywnych pracowników.','Część danych nadal się wczytuje — ponawiamy automatycznie.','Spróbuj ponownie','Kalendarz pracownika','Zamknij','Zmiana','Nieobecność','Weekend','Planowana zmiana','Godziny do sprawdzenia','Brak wpisów','Wszystkie zakłady','Wszyscy pracownicy','Pokaż więcej','Przypisani pracownicy','Wybierz dzień, aby zobaczyć wpisy.','Sprawdź godziny','Otwórz wiadomości'],
 uk:['Виробництва','Працівники','Години','Дні відсутності','На перевірці','Непрочитані повідомлення','Внутрішнє','Підключене','Виробництв ще немає.','Немає активних працівників.','Частина даних ще завантажується — повторюємо автоматично.','Спробувати знову','Календар працівника','Закрити','Зміна','Відсутність','Субота й неділя','Зміна за графіком','Години на перевірці','Немає записів','Усі виробництва','Усі працівники','Показати ще','Призначено працівників','Виберіть день, щоб переглянути записи.','Перевірити години','Відкрити повідомлення'],
};
const deniedWords={
 en:'No access to some of this information. Automatic retries are stopped — use Retry after access is restored.',
 ru:'Нет доступа к части данных. Автоматические повторы остановлены — нажмите «Повторить», когда доступ восстановят.',
 pl:'Brak dostępu do części danych. Automatyczne ponawianie wstrzymano — użyj „Spróbuj ponownie”, gdy dostęp wróci.',
 uk:'Немає доступу до частини даних. Автоматичні повтори зупинено — натисніть «Спробувати знову», коли доступ відновлять.',
};
const productionWords={
 en:{title:'Production overview',stats:'Hours this month',factory:'Production partner',history:'Worked here this month',empty:'No workers assigned and no hours recorded for this month.',open:'Open production settings',shifts:'Shifts'},
 ru:{title:'Обзор производства',stats:'Часы за месяц',factory:'Производство-партнёр',history:'Работал здесь в этом месяце',empty:'Нет назначенных работников и записанных часов за этот месяц.',open:'Открыть настройки производства',shifts:'Смены'},
 pl:{title:'Podgląd zakładu',stats:'Godziny w miesiącu',factory:'Zakład partnerski',history:'Praca w tym zakładzie w tym miesiącu',empty:'Brak przypisanych pracowników i zapisanych godzin w tym miesiącu.',open:'Otwórz ustawienia zakładu',shifts:'Zmiany'},
 uk:{title:'Огляд виробництва',stats:'Години за місяць',factory:'Виробництво-партнер',history:'Працював тут цього місяця',empty:'Немає призначених працівників і записаних годин за цей місяць.',open:'Відкрити налаштування виробництва',shifts:'Зміни'},
};
const productionCountLabels={
 en:{planned:'Expected (not counted)',details:'See shifts'},
 pl:{planned:'Przewidywane (nie wliczone)',details:'Pokaż zmiany'},
 ru:{planned:'Ожидается (не учтено)',details:'Показать смены'},
 uk:{planned:'Очікується (не враховано)',details:'Показати зміни'},
};
const factoryHoursStatus={
 en:{live:'Unsent factory record',awaiting:'Awaiting verification',expected:'Expected checkout'},
 ru:{live:'Завод ещё не отправил смену',awaiting:'Ожидает проверки',expected:'Ожидаемое окончание'},
 pl:{live:'Niewysłany wpis zakładu',awaiting:'Do sprawdzenia',expected:'Przewidywane zakończenie'},
 uk:{live:'Завод ще не надіслав зміну',awaiting:'Очікує перевірки',expected:'Очікуване завершення'},
};
type Read<T>={data?:T;error?:true;denied?:true};
// Stale-while-revalidate: the last successful read for this workspace and
// member paints instantly, a fresh read runs behind it and silently replaces
// it. A failed refresh keeps the stale data and retries itself when the tab
// regains focus or the network returns, so nobody has to reload by hand.
// Denials evict the snapshot instead of showing data rights no longer cover.
function useRead<T>(name:string,org:string,member:string,enabled:boolean,revision:number,read:(signal:AbortSignal)=>Promise<T>,scope=''){
 const key=readCacheKey(name,org,member,scope);
 const [state,setState]=useState<Read<T>&{key?:string}>(()=>({key,data:getCachedRead<T>(key)?.data}));
 const [attempt,retry]=useState(0),[tick,setTick]=useState(0);
 const busy=useRef<AbortController|undefined>(undefined),forced=useRef(revision),deniedRef=useRef(false);
 deniedRef.current=state.key===key&&state.denied===true;
 useEffect(()=>{
  if(!enabled)return;
  const cached=getCachedRead<T>(key);
  if(cached)setState(current=>current.key===key&&current.data!==undefined?current:{key,data:cached.data});
  // A fresh snapshot needs no request on a quick return to this section;
  // the manual Retry button (revision) and focus/online retries still force one.
  if(cached?.fresh&&attempt===0&&forced.current===revision)return;
  forced.current=revision;
  const c=new AbortController();busy.current=c;
  // Retry transient failures automatically; the manual Retry button stays as the last resort.
  void readWithRetry(read,c.signal,4).then(data=>{
   if(c.signal.aborted)return;
   setCachedRead(key,data);setState({key,data});
  },error=>{
   if(c.signal.aborted)return;
   const denied=error instanceof Error&&(error.message==='denied'||error.message==='login')||
    error instanceof TemporaryReadError&&(error.status===401||error.status===403);
   if(denied){dropCachedRead(key);setState({key,error:true,denied:true});return}
   setState(current=>({key,data:current.key===key?current.data:getCachedRead<T>(key)?.data,error:true}));
  }).finally(()=>{if(busy.current===c)busy.current=undefined});
  return()=>c.abort();
 // read closes over the workspace identity only.
 },[org,member,enabled,revision,key,attempt]);
 const failed=state.key===key&&state.error===true&&!state.denied;
 useEffect(()=>{
  if(!enabled||!failed)return;
  // A failed load retries itself on a timer while the section stays open;
  // nobody should have to reload the page to see their hours.
  const timer=window.setTimeout(()=>{if(busy.current||document.visibilityState==='hidden')setTick(n=>n+1);else retry(n=>n+1)},autoRetryDelay(attempt));
  return()=>window.clearTimeout(timer);
 },[enabled,failed,attempt,key,tick]);
 useEffect(()=>{
  if(!enabled)return;
  const wake=()=>{
   // A final denial is not transient: focus/online must not retry it.
   // The manual Retry button (revision) still forces a fresh read.
   if(deniedRef.current||busy.current||document.visibilityState==='hidden')return;
   const cached=getCachedRead<T>(key);
   if(!cached?.fresh)retry(n=>n+1);
  };
  window.addEventListener('focus',wake);window.addEventListener('online',wake);
  document.addEventListener('visibilitychange',wake);
  return()=>{window.removeEventListener('focus',wake);window.removeEventListener('online',wake);
   document.removeEventListener('visibilitychange',wake)};
 },[enabled,key]);
 return enabled&&state.key===key?state:{data:getCachedRead<T>(key)?.data};
}
type Props={org:string;member:string;sites:{id:string;name:string}[];productions:boolean;names:boolean;internal:boolean;factory:boolean;teamEnabled:boolean;reviews:Request[];reviewsReady:boolean;messageStates?:Readonly<Record<string,string>>;selectedSite?:string;onSelectSite:(id?:string)=>void};

export function AgencyOverview({org,member,sites,productions,names,internal,factory,teamEnabled,reviews,reviewsReady,messageStates,selectedSite,onSelectSite}:Props){
 const {t,i18n}=useTranslation(),lang=(i18n.resolvedLanguage??'en').split('-')[0];
 const c=words[lang as keyof typeof words]??words.en;
 const pc=productionWords[lang as keyof typeof productionWords]??productionWords.en;
 const hoursStatus=factoryHoursStatus[lang as keyof typeof factoryHoursStatus]??factoryHoursStatus.en;
 const productionCounts=productionCountLabels[lang as keyof typeof productionCountLabels]??productionCountLabels.en;
 const [month,setMonth]=useState(warsawEstimateMonth),[revision,reload]=useState(0);
 const [siteLimit,moreSites]=useState(8),[workerLimit,moreWorkers]=useState(8);
 const [worker,open]=useState<string>(),[day,select]=useState<string>();
 const root='/workspace/'+org;
 const [summaryEnabled,enableSummary]=useState(false);
 // Give the main cabinet and basic directory a paint before requesting full reports.
 useEffect(()=>{
  let second=0;
  const first=requestAnimationFrame(()=>{second=requestAnimationFrame(()=>enableSummary(true));});
  return()=>{cancelAnimationFrame(first);if(second)cancelAnimationFrame(second);};
 },[]);
 const team=useTeamHome(org,month,teamEnabled);
 const memberNames=useMemberNames(names?org:undefined,revision);
 const internalRead=useRead('agency-internal-hours',org,member,internal&&summaryEnabled,revision,async signal=>{
  const v=parseTimecards(await timecardCall(org,'context-live',undefined,signal,month),org);
  if(v.role!=='agency_admin'||v.membershipId!==member||v.scopeMonth!==month)throw Error('denied');return v;
 },month);
 const factoryRead=useRead('agency-factory-hours',org,member,factory&&summaryEnabled,revision,async signal=>{
  const v=parseFactoryHours(await factoryHoursCall(org,'context',undefined,signal,{month}),org);
  if(v.role!=='agency_admin'||v.membershipId!==member||v.scopeMonth!==month)throw Error('denied');return v;
 },month);
 const setup=useRead('agency-setup',org,member,productions,revision,async signal=>{
  const v=parseSetupContext(await factoryCall('context',undefined,signal));
  if(!v.memberships.some(x=>x.organizationId===org&&x.id===member&&x.role==='agency_admin'))throw Error('denied');return v;
 });
 const named=memberNames.context?.workers.filter(w=>w.organizationId===org);
 const roster=(named?named.filter(w=>w.state==='active').map(w=>w.membershipId):setup.data?.workers.filter(w=>w.organizationId===org).map(w=>w.id)??[]);
 const workers=[...new Set(roster)].map(id=>({id,label:memberNames.label(id,false)})).sort((a,b)=>a.label.localeCompare(b.label,lang));
 const active=workers.find(w=>w.id===worker);
 const summary=useMemo(()=>agencyOverview({org,member,month,initialSites:sites,setup:setup.data,internal:internalRead.data,factory:factoryRead.data,team:teamEnabled?team.value:undefined,requests:reviews,messageStates,now:Date.now()}),
  [org,member,month,sites,setup.data,internalRead.data,factoryRead.data,team.value,teamEnabled,reviews,messageStates]);
 const {offset,days}=overviewDays(month,active?summary.workers.get(active.id):undefined);
 const dateText=new Intl.DateTimeFormat(lang,{timeZone:'UTC',dateStyle:'full'});
 const title=new Intl.DateTimeFormat(lang,{timeZone:'UTC',month:'long',year:'numeric'}).format(new Date(month+'-01T12:00:00Z'));
 const weekdays=new Intl.DateTimeFormat(lang,{weekday:'short',timeZone:'UTC'});
 const selected=days.find(d=>d.day===day);
 const kinds={shift:c[14],live:hoursStatus.live,absence:c[15],weekend:c[16],planned:c[17],review:c[18],empty:c[19]};
 const legend=['shift','live','absence','weekend','planned','review'] as const;
 const error=setup.error||internalRead.error||factoryRead.error||names&&memberNames.state==='unavailable'||teamEnabled&&team.error&&team.error!=='loading';
 const denied=setup.denied||internalRead.denied||factoryRead.denied||teamEnabled&&team.error==='denied';
 const loading=productions&&!setup.data&&!setup.error||internal&&!internalRead.data&&!internalRead.error||factory&&!factoryRead.data&&!factoryRead.error||names&&!named&&memberNames.state==='checking'||teamEnabled&&team.error==='loading';
 // Let the cabinet controls appear while reports load. Report sections keep their own loading state.
 const hoursReady=(!internal||!!internalRead.data)&&(!factory||!!factoryRead.data)&&(internal||factory);
 const absenceReady=teamEnabled&&!!team.value;
 const amount=(value:number|undefined,ready:boolean)=>ready?minutesLabel(value??0):'—';
 const updateMonth=(n:number)=>{
  const base=new Date(month+'-01T12:00:00Z');base.setUTCMonth(base.getUTCMonth()+n);setMonth(base.toISOString().slice(0,7));select(undefined);
 };
 const siteMinutes=new Map<string,number>();
 for(const s of summary.shifts)siteMinutes.set(s.site,(siteMinutes.get(s.site)??0)+s.minutes);
 const siteHasHours=(kind:'internal'|'connected'|undefined)=>kind==='internal'?!!internalRead.data:kind==='connected'?!!factoryRead.data:hoursReady;
 const siteHasRoster=(kind:'internal'|'connected'|undefined)=>!!setup.data&&(kind!=='connected'||!!factoryRead.data);
 const site=summary.sites.find(row=>row.id===selectedSite);
 const production=useMemo(()=>site?productionOverview(site.id,site.workers,summary.shifts):undefined,[site,summary.shifts]);
 const [productionWorkerLimit,setProductionWorkerLimit]=useState(12);
 useEffect(()=>setProductionWorkerLimit(12),[selectedSite,month]);
 const productionWorkers=production?.workers.map(row=>({...row,label:memberNames.label(row.id,false)}))
  .sort((a,b)=>Number(b.assigned)-Number(a.assigned)||a.label.localeCompare(b.label,lang));
 const sortedSites=[...summary.sites].sort((a,b)=>a.name.localeCompare(b.name,lang));
 const absencesByWorker=new Map(workers.map(w=>{
  const dates=new Set<string>();
  for(const report of summary.workers.get(w.id)?.absences??[])for(const d of days)if(report.from<=d.day&&d.day<=report.to)dates.add(d.day);
  return [w.id,dates.size];
 }));
 const pager=<div className="agency-overview__month"><button className="icon-button" type="button" aria-label={t('workflow.calendar.previous')} onClick={()=>updateMonth(-1)}><ChevronLeft size={18}/></button><strong aria-live="polite">{title}</strong><button className="icon-button" type="button" aria-label={t('workflow.calendar.next')} onClick={()=>updateMonth(1)}><ChevronRight size={18}/></button></div>;
 return <section className="agency-overview" aria-label={t('nav.agencyHome')}>
  <SubscriptionSummary kind="agency" used={named&&memberNames.state==='ready'?workers.length:null} organizationId={org}/>
  {pager}
  {loading&&<p role="status" className="muted-copy">{t('memberNames.checking')}</p>}
  {error&&<p role="status" className="agency-overview__status">{denied?(deniedWords[lang as keyof typeof deniedWords]??deniedWords.en):c[10]} <button type="button" className="button button--outline button--small" onClick={()=>{reload(n=>n+1);team.refresh()}}>{c[11]}</button></p>}
  <div className="agency-overview__panels">
   <section className="dashboard-panel">
    <div className="panel-heading"><h2><Building2 size={18}/> {c[0]}</h2><Link to={root+'/setup'}>{c[20]}</Link></div>
    <ul className="agency-overview__list">{sortedSites.slice(0,siteLimit).map(site=><li key={site.id}>
     <button type="button" aria-haspopup="dialog" onClick={()=>onSelectSite(site.id)}><strong>{site.name}</strong>{site.kind&&<span>{site.kind==='internal'?c[6]:c[7]}</span>}
      <div className="agency-overview__metrics"><span>{c[23]}: {siteHasRoster(site.kind)?site.workers.size:'—'}</span><span>{c[2]}: {amount(siteMinutes.get(site.id),siteHasHours(site.kind))}</span></div>
     </button>
    </li>)}</ul>
    {!sortedSites.length&&!loading&&!setup.error&&<p>{c[8]}</p>}
    {sortedSites.length>siteLimit&&<button type="button" className="button button--outline button--small" onClick={()=>moreSites(n=>n+8)}>{c[22]}</button>}
   </section>
   <section className="dashboard-panel">
    <div className="panel-heading"><h2><UsersRound size={18}/> {c[1]}</h2><Link to={root+'/workers'}>{c[21]}</Link></div>
    <ul className="agency-overview__list">{workers.slice(0,workerLimit).map(w=>{
     const data=summary.workers.get(w.id);
     return <li key={w.id}><button type="button" aria-haspopup="dialog" onClick={()=>{select(data?.shifts.reduce<string|undefined>((latest,shift)=>shift.minutes>0&&(!latest||shift.day>latest)?shift.day:latest,undefined));open(w.id)}}>
      <strong>{w.label}</strong><div className="agency-overview__metrics">
       <span>{c[2]}: {amount(data?.shifts.reduce((n,s)=>n+s.minutes,0),hoursReady)}</span><span>{c[3]}: {absenceReady?absencesByWorker.get(w.id):'—'}</span>
       <span data-attention={!!data?.reviews.length}>{c[4]}: {reviewsReady?data?.reviews.length??0:'—'}</span>
       <span data-attention={!!data?.messages}>{c[5]}: {absenceReady?data?.messages??0:'—'}</span>
      </div>
     </button></li>;
    })}</ul>
    {!workers.length&&!loading&&(named||setup.data)&&<p>{c[9]}</p>}
    {workers.length>workerLimit&&<button type="button" className="button button--outline button--small" onClick={()=>moreWorkers(n=>n+8)}>{c[22]}</button>}
   </section>
  </div>
  {site&&production&&<AgencyBookDrawer title={site.name+' · '+pc.title} closeLabel={c[13]} centered onClose={()=>onSelectSite()}>
   <section className="agency-book-section agency-production-overview">
    {site.kind&&<p className="muted-copy">{site.kind==='internal'?c[6]:c[7]}{site.factoryName&&site.factoryName!==site.name?' · '+pc.factory+': '+site.factoryName:''}</p>}
    <dl className="agency-production-overview__stats">
     <div><dt>{c[23]}</dt><dd>{siteHasRoster(site.kind)?site.workers.size:'—'}</dd></div>
     <div><dt>{pc.stats} · {title}</dt><dd>{amount(production.totalMinutes,siteHasHours(site.kind))}</dd></div>
     {!!production.totalExpectedMinutes&&siteHasHours(site.kind)&&<div><dt>{productionCounts.planned}</dt><dd>{minutesLabel(production.totalExpectedMinutes)}</dd></div>}
    </dl>
    {loading&&(!siteHasRoster(site.kind)||!siteHasHours(site.kind))&&<p role="status">{t('memberNames.checking')}</p>}
    {!loading&&error&&(!siteHasRoster(site.kind)||!siteHasHours(site.kind))&&<p role="status">{denied?(deniedWords[lang as keyof typeof deniedWords]??deniedWords.en):c[10]}</p>}
    <h3>{c[1]}</h3>
    {!!productionWorkers?.length&&<ul className="agency-production-overview__workers">
     {productionWorkers.slice(0,productionWorkerLimit).map(row=>{
      const records=productionWorkerShifts(site.id,row.id,summary.shifts);
      return <li key={row.id}><div>
       <strong>{row.label}</strong>{!row.assigned&&siteHasRoster(site.kind)&&<small>{pc.history}</small>}
      </div>
      <div className="agency-production-overview__worker-hours"><strong>{amount(row.minutes,siteHasHours(site.kind))}</strong>
       {siteHasHours(site.kind)&&<small>{pc.shifts}: {row.shifts}</small>}
       {!!row.expectedMinutes&&<small>{productionCounts.planned}: {minutesLabel(row.expectedMinutes)} · {pc.shifts.toLowerCase()}: {row.expectedShifts}</small>}
      </div>
      {!!records.length&&<details className="agency-production-overview__entries" open={productionWorkers.length===1&&row.expectedShifts?true:undefined}>
       <summary>{productionCounts.details}</summary><ul>{records.map(record=><li key={record.id}>
        <time dateTime={record.day}>{dateText.format(new Date(record.day+'T12:00:00Z'))}</time>
        <span>{record.start}-{record.end} · {minutesLabel(record.expectedMinutes??record.minutes)}</span>
        {record.expectedMinutes?<small>{productionCounts.planned}</small>:record.factoryState&&<small>
         {record.factoryState==='ready'?record.tentative?hoursStatus.awaiting:hoursStatus.live:t('factoryHours.'+record.factoryState)}
        </small>}
       </li>)}</ul>
      </details>}
     </li>})}
    </ul>}
    {siteHasRoster(site.kind)&&siteHasHours(site.kind)&&!productionWorkers?.length&&<p className="muted-copy">{pc.empty}</p>}
    {(productionWorkers?.length??0)>productionWorkerLimit&&<button className="button button--outline button--small" type="button" onClick={()=>setProductionWorkerLimit(n=>n+12)}>{c[22]}</button>}
    <p><Link to={root+'/setup?site='+site.id}>{pc.open}</Link></p>
   </section>
  </AgencyBookDrawer>}
  {active&&<AgencyBookDrawer title={active.label} closeLabel={c[13]} centered onClose={()=>open(undefined)}>
   {pager}
   <div className="agency-overview__legend">{legend.map(k=><span key={k} data-kind={k}>{kinds[k]}</span>)}</div>
   <div className="agency-overview__calendar">
    {Array.from({length:7},(_,i)=><span key={'weekday'+i}>{weekdays.format(new Date(Date.UTC(2026,0,5+i,12)))}</span>)}
    {Array.from({length:offset},(_,i)=><span key={'pad'+i} aria-hidden="true"/>)}
    {days.map((d,i)=><button key={d.day} type="button" data-kind={d.kind} aria-label={dateText.format(new Date(d.day+'T12:00:00Z'))+', '+kinds[d.kind]} aria-pressed={d.day===day} onClick={()=>select(d.day)}>
     {i+1}{d.minutes>0&&<small>{minutesLabel(d.minutes)}</small>}
    </button>)}
   </div>
   {selected?<div className="agency-book-section" aria-live="polite">
    <strong>{dateText.format(new Date(selected.day+'T12:00:00Z'))} · {kinds[selected.kind]}</strong>
    {selected.shifts.map(s=><p key={s.site+'/'+s.id}>
     {s.start}-{s.end} · {s.factoryState&&s.tentative&&s.minutes===0?hoursStatus.expected:minutesLabel(s.minutes)} · {summary.sites.find(site=>site.id===s.site)?.name??s.siteName??''}
     {s.factoryState&&<small className="agency-overview__shift-status">{s.factoryState==='ready'?s.tentative?hoursStatus.awaiting:hoursStatus.live:t('factoryHours.'+s.factoryState)}</small>}
    </p>)}
    {selected.absences.map((a,i)=><p key={i}>{c[15]}{a.site&&summary.sites.find(s=>s.id===a.site)?' · '+summary.sites.find(s=>s.id===a.site)?.name:''}</p>)}
    {selected.reviews.map(r=><p key={r.id}><Link to={root+'/timecards#earlier-shift-'+r.id}>{c[25]} · {r.startTime}–{r.endTime}</Link></p>)}
   </div>:<p className="muted-copy">{c[24]}</p>}
   {!!summary.workers.get(active.id)?.messages&&<Link to={root+'/messages'}>{c[26]}</Link>}
  </AgencyBookDrawer>}
 </section>;
}

