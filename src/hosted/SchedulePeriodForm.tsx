import {useRef,useState,type FormEvent,type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {CalendarRange} from 'lucide-react';
import {cleanTeamDay,warsawTeamDay} from './team-communication';
import {leaderScheduleDates,leaderScheduleWeekdays} from './leader-schedule';
import {changed,teamCall} from './team-workflow';

const words={
 pl:{title:'Ułóż grafik',intro:'Wybierz okres, ustaw godziny i wskaż pracowników. Grafik pojawi się w ich kontach.',range:'Okres',from:'Data od',to:'Data do',days:'Dni tygodnia',time:'Godziny zmiany',start:'Od godziny',end:'Do godziny',workers:'Pracownicy',choose:'Wybierz zakład',noSite:'Brak zakładu z dostępem do planowania.',noTeam:'Najpierw przyjmij pracownika do swojej drużyny.',noWorkers:'W tym zakładzie nie ma dostępnych pracowników.',one:'Te same godziny we wszystkich wybranych dniach. Maksymalnie 31 dni.',overnight:'Zmiana kończy się następnego dnia.',past:'Godzina rozpoczęcia na dziś już minęła. Zmień datę lub godzinę.',invalid:'Wybierz co najmniej jeden dzień i różne godziny rozpoczęcia i zakończenia.',select:'Zaznacz widocznych',clear:'Odznacz',search:'Szukaj pracownika',submit:'Zapisz grafik',pending:'Zapisywanie…',success:'Grafik zapisany.',error:'Nie udało się potwierdzić zapisu. Sprawdź daty i przydziały pracowników, a następnie spróbuj ponownie.',planned:'To plan, nie ewidencja przepracowanych godzin.',count:(d:number,w:number)=>'Dni: '+d+' · Pracownicy: '+w+'/100',manage:'Zapisany grafik i zmiany'},
 ru:{title:'Составить график',intro:'Выбери период, часы и работников. График появится в их кабинетах.',range:'Период',from:'Дата с',to:'Дата по',days:'Дни недели',time:'Время смены',start:'Начало',end:'Окончание',workers:'Работники',choose:'Выбери производство',noSite:'Нет производства, где доступно планирование.',noTeam:'Сначала прими работника в свою команду.',noWorkers:'На этом производстве нет доступных работников.',one:'Время для всех выбранных дней одинаковое. Период до 31 дня.',overnight:'Смена закончится на следующий день.',past:'Это время начала на сегодня уже прошло. Поменяй дату или время.',invalid:'Выбери хотя бы один день и укажи разное время начала и окончания.',select:'Выбрать видимых',clear:'Снять выбор',search:'Найти работника',submit:'Сохранить график',pending:'Сохраняю…',success:'График сохранён.',error:'Не удалось подтвердить сохранение. Проверь даты и назначения работников, затем попробуй ещё раз.',planned:'График не записывает отработанные часы.',count:(d:number,w:number)=>'Дней: '+d+' · Работников: '+w+'/100',manage:'Сохранённый график и правки'},
 uk:{title:'Скласти графік',intro:'Вибери період, години й працівників. Графік з’явиться в їхніх кабінетах.',range:'Період',from:'Дата з',to:'Дата до',days:'Дні тижня',time:'Час зміни',start:'Початок',end:'Закінчення',workers:'Працівники',choose:'Вибери виробництво',noSite:'Немає виробництва, де доступне планування.',noTeam:'Спочатку прийми працівника у свою команду.',noWorkers:'На цьому виробництві немає доступних працівників.',one:'Час однаковий для всіх вибраних днів. Період до 31 дня.',overnight:'Зміна закінчиться наступного дня.',past:'Час початку на сьогодні вже минув. Зміни дату або час.',invalid:'Вибери хоча б один день і вкажи різний час початку та закінчення.',select:'Вибрати видимих',clear:'Зняти вибір',search:'Знайти працівника',submit:'Зберегти графік',pending:'Зберігаю…',success:'Графік збережено.',error:'Не вдалося підтвердити збереження. Перевір дати й призначення працівників, а тоді спробуй ще раз.',planned:'Графік не записує відпрацьовані години.',count:(d:number,w:number)=>'Днів: '+d+' · Працівників: '+w+'/100',manage:'Збережений графік і зміни'},
 en:{title:'Create a schedule',intro:'Choose the period, hours and workers. The schedule will appear in their accounts.',range:'Period',from:'From date',to:'Through date',days:'Days of the week',time:'Shift hours',start:'Start',end:'End',workers:'Workers',choose:'Choose worksite',noSite:'No worksite is available for scheduling.',noTeam:'Accept a worker into your team first.',noWorkers:'No eligible workers at this worksite.',one:'The same hours apply to all selected days. Up to 31 days.',overnight:'The shift ends the next day.',past:'Today’s start time has passed. Change the date or time.',invalid:'Choose at least one day and different start and end times.',select:'Select visible workers',clear:'Clear selection',search:'Find a worker',submit:'Save schedule',pending:'Saving…',success:'Schedule saved.',error:'Could not confirm the save. Check the dates and worker assignments, then try again.',planned:'A schedule does not record hours worked.',count:(d:number,w:number)=>'Days: '+d+' · Workers: '+w+'/100',manage:'Saved schedule and edits'},
} as const;
export const scheduleWords=(lang:string)=>words[lang.split('-')[0] as keyof typeof words]??words.en;

type Site={id:string;name:string;workers:string[]};
const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
function tomorrow(){
 const day=new Date(warsawTeamDay()+'T00:00:00Z');day.setUTCDate(day.getUTCDate()+1);return day.toISOString().slice(0,10);
}
export function SchedulePeriodForm({organizationId,sites,siteId,onSiteChange,workerLabel,foreman=false,workerStatus}:{organizationId:string;sites:Site[];siteId?:string;onSiteChange?:(site:string)=>void;workerLabel:(id:string)=>string;foreman?:boolean;workerStatus?:ReactNode}){
 const {t,i18n}=useTranslation(),c=scheduleWords(i18n.language);
 const [requested,chooseSite]=useState(''),[from,setFrom]=useState(tomorrow),[to,setTo]=useState(tomorrow);
 const [start,setStart]=useState('06:00'),[end,setEnd]=useState('14:00'),[weekdays,setWeekdays]=useState<number[]>([1,2,3,4,5]);
 const [picked,setPicked]=useState<string[]>([]),[query,setQuery]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState<'success'|'error'>();
 const pending=useRef(false),attempt=useRef<{signature:string;id:string}|undefined>(undefined);
 const site=sites.find(s=>s.id===(siteId??requested))??(sites.length===1?sites[0]:undefined);
 const allowed=new Set(site?.workers??[]),chosen=picked.filter(id=>allowed.has(id));
 const shown=[...allowed].map(id=>({id,name:workerLabel(id)})).filter(w=>w.name.toLocaleLowerCase(i18n.language).includes(query.trim().toLocaleLowerCase(i18n.language)))
  .sort((a,b)=>a.name.localeCompare(b.name,i18n.language)||a.id.localeCompare(b.id));
 const effectiveDays=from===to?[...leaderScheduleWeekdays]:weekdays,dates=leaderScheduleDates(from,to,effectiveDays);
 const today=warsawTeamDay(),now=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Warsaw',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
 const past=!!dates.length&&(dates[0]<today||dates[0]===today&&start<=now);
 const valid=!!site&&dates.length>0&&chosen.length>0&&chosen.length<=100&&time.test(start)&&time.test(end)&&start!==end&&!past;
 const clearNotice=()=>setNotice(undefined);
 const maxEnd=cleanTeamDay(from)?new Date(Date.parse(from+'T00:00:00Z')+30*86_400_000).toISOString().slice(0,10):undefined;
 function changeSite(id:string){
  chooseSite(id);onSiteChange?.(id);setPicked([]);setQuery('');clearNotice();
 }
 function setDay(iso:string,first:boolean){
  if(first){setFrom(iso);if(iso>to)setTo(iso)}else setTo(iso);
  clearNotice();
 }
 async function save(e:FormEvent){
  e.preventDefault();if(!valid||!site||pending.current)return;
  pending.current=true;setBusy(true);clearNotice();
  const body={siteId:site.id,recipients:[...chosen].sort(),payload:{dateFrom:from,dateTo:to,startTime:start,endTime:end,weekdays:effectiveDays}};
  const signature=JSON.stringify(body),operationId=attempt.current?.signature===signature?attempt.current.id:crypto.randomUUID();
  attempt.current={signature,id:operationId};
  const controller=new AbortController(),timeout=window.setTimeout(()=>controller.abort(),15000);
  try{
   const result=await teamCall(organizationId,'schedule-range',{...body,operationId},controller.signal);
   if(result.shifts.length!==dates.length)throw Error('wrong receipt');
   attempt.current=undefined;setNotice('success');changed();
  }catch{setNotice('error')}finally{clearTimeout(timeout);pending.current=false;setBusy(false)}
 }
 return <section className="notice-box agency-schedule-editor" aria-label={c.title}>
  <h2><CalendarRange size={19} aria-hidden="true"/> {c.title}</h2><p>{c.intro}</p>
  {!sites.length?<p role="status">{c.noSite}</p>:<form className="auth-form" onSubmit={save} aria-busy={busy}>
   <fieldset disabled={busy}>
    {sites.length>1&&<label className="field-label">{t('timecards.site')}<select value={site?.id??''} required onChange={e=>changeSite(e.target.value)}>
     <option value="">{c.choose}</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
    </select></label>}
    {sites.length===1&&<p><strong>{sites[0].name}</strong></p>}
    <fieldset><legend>{c.range}</legend><div className="agency-schedule-times">
     <label className="field-label">{c.from}<input type="date" required min={today} value={from} onChange={e=>setDay(e.target.value,true)}/></label>
     <label className="field-label">{c.to}<input type="date" required min={cleanTeamDay(from)?from:today} max={maxEnd} value={to} onChange={e=>setDay(e.target.value,false)}/></label>
    </div><small>{c.one}</small></fieldset>
    {from!==to&&<fieldset><legend>{c.days}</legend><div className="team-recipients">
     {leaderScheduleWeekdays.map((day,index)=><label key={day}><input type="checkbox" checked={weekdays.includes(day)}
      onChange={e=>{setWeekdays(a=>e.target.checked?[...a,day]:a.filter(d=>d!==day));clearNotice()}}/>{t('workflow.calendar.days.'+['mon','tue','wed','thu','fri','sat','sun'][index])}</label>)}
    </div></fieldset>}
    <fieldset><legend>{c.time}</legend><div className="agency-schedule-times">
     <label className="field-label">{c.start}<input required type="time" value={start} onChange={e=>{setStart(e.target.value);clearNotice()}}/></label>
     <label className="field-label">{c.end}<input required type="time" value={end} onChange={e=>{setEnd(e.target.value);clearNotice()}}/></label>
    </div>{time.test(start)&&time.test(end)&&end<start&&<small>{c.overnight}</small>}</fieldset>
    {site&&<fieldset className="agency-schedule-audience"><legend>{c.workers}</legend>
     {allowed.size>8&&<label className="field-label">{c.search}<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
     {workerStatus??(allowed.size===0?<p>{foreman?c.noTeam:c.noWorkers}</p>:<>
      {allowed.size>1&&<div className="form-actions"><button type="button" className="button button--outline button--small" disabled={!shown.length} onClick={()=>{setPicked([...new Set([...chosen,...shown.map(w=>w.id)])].slice(0,100));clearNotice()}}>{c.select}</button>
       <button type="button" className="button button--outline button--small" disabled={!chosen.length} onClick={()=>{setPicked([]);clearNotice()}}>{c.clear}</button></div>}
      <ul>{shown.map(w=><li key={w.id}><label><input type="checkbox" checked={chosen.includes(w.id)} disabled={chosen.length>=100&&!chosen.includes(w.id)}
       onChange={e=>{setPicked(e.target.checked?[...chosen,w.id]:chosen.filter(id=>id!==w.id));clearNotice()}}/>{w.name}</label></li>)}</ul>
     </>)}
    </fieldset>}
    <p>{c.count(dates.length,chosen.length)} · {c.planned}</p>
    {(past||!dates.length||start===end)&&<p role="status">{past?c.past:c.invalid}</p>}
    <div><button className="button button--primary" disabled={!valid||busy||notice==='success'}>{busy?c.pending:c.submit}</button></div>
   </fieldset>
  </form>}
  {notice&&<p role={notice==='success'?'status':'alert'}>{c[notice]}</p>}
 </section>;
}
