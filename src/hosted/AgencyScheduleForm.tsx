import '../styles/team-workflow.css';
import {useRef,useState,type FormEvent} from 'react';
import {teamCall,changed,type TeamContext,type TeamEntry} from './team-workflow';
import {cleanTeamDay,warsawTeamDay} from './team-communication';
import {ScheduleWeekPager} from './ScheduleWeekPager';

const formCopy={
 pl:{title:'Zaplanuj zmianę',hint:'Tylko dla własnych pracowników przypisanych do wewnętrznego zakładu. Grafik nie zapisuje przepracowanych godzin.',site:'Zakład',choose:'Wybierz zakład',date:'Data zmiany',start:'Od',end:'Do',workers:'Pracownicy',search:'Szukaj pracownika',all:'Zaznacz widocznych',clear:'Wyczyść wybór',none:'Brak pracowników na tej liście.',limit:'Wybrano {n} z maks. 100',save:'Zapisz w grafiku',change:'Zapisz zmianę grafiku',saved:'Zapisano w grafiku pracowników.',invalid:'Wybierz pracowników, przyszłą datę i różne godziny.',failure:'Nie udało się potwierdzić zapisu. Sprawdź datę i przydziały pracowników, a następnie spróbuj ponownie.',overnight:'Koniec zmiany wypada następnego dnia.',edit:'Edytuj',cancel:'Odwołaj zmianę',stop:'Wróć do nowej zmiany',ask:'Odwołać tę zmianę w grafiku pracowników?',cancelled:'Odwołano zmianę.'},
 ru:{title:'Назначить смену',hint:'Только своим работникам, закреплённым за внутренней площадкой. График не записывает отработанные часы.',site:'Площадка',choose:'Выберите площадку',date:'Дата смены',start:'С',end:'До',workers:'Работники',search:'Поиск работника',all:'Отметить видимых',clear:'Снять выбор',none:'В этом списке нет работников.',limit:'Выбрано {n} из 100',save:'Сохранить в графике',change:'Сохранить правку',saved:'Смена появилась в графике работников.',invalid:'Выберите работников, дату будущей смены и разные часы начала и окончания.',failure:'Не удалось подтвердить сохранение. Проверьте дату и привязку работников к площадке, затем повторите.',overnight:'Смена закончится на следующий день.',edit:'Изменить',cancel:'Отменить смену',stop:'Вернуться к новой смене',ask:'Отменить эту смену в графике работников?',cancelled:'Смена отменена.'},
 uk:{title:'Запланувати зміну',hint:'Лише для власних працівників, закріплених за внутрішнім майданчиком. Графік не записує відпрацьовані години.',site:'Майданчик',choose:'Виберіть майданчик',date:'Дата зміни',start:'З',end:'До',workers:'Працівники',search:'Пошук працівника',all:'Позначити видимих',clear:'Зняти вибір',none:'У цьому списку немає працівників.',limit:'Вибрано {n} із 100',save:'Зберегти у графіку',change:'Зберегти правку',saved:'Зміну збережено у графіку працівників.',invalid:'Виберіть працівників, майбутню дату та різний час початку й кінця зміни.',failure:'Не вдалося підтвердити збереження. Перевірте дату та призначення працівників, а тоді спробуйте ще раз.',overnight:'Зміна закінчиться наступного дня.',edit:'Редагувати',cancel:'Скасувати зміну',stop:'Повернутися до нової зміни',ask:'Скасувати цю зміну у графіку працівників?',cancelled:'Зміну скасовано.'},
 en:{title:'Schedule a shift',hint:'For your own workers assigned to an internal worksite. A schedule does not record hours worked.',site:'Worksite',choose:'Choose worksite',date:'Shift date',start:'From',end:'To',workers:'Workers',search:'Find a worker',all:'Select visible workers',clear:'Clear selection',none:'No workers in this list.',limit:'Selected {n} of 100',save:'Save to schedule',change:'Save changes',saved:'Saved to the workers’ schedules.',invalid:'Choose workers, a future date and different start and end times.',failure:'Could not confirm the save. Check the date and worker assignments, then try again.',overnight:'The shift ends the next day.',edit:'Edit',cancel:'Cancel shift',stop:'Return to new shift',ask:'Cancel this shift in the workers’ schedules?',cancelled:'Shift cancelled.'},
};
const factoryHints={pl:'Dla pracowników z aktywnym przydziałem do tej lokalizacji, także agencyjnych. Grafik nie zapisuje przepracowanych godzin.',ru:'Для работников, назначенных на эту площадку, в том числе из агентств. График не записывает отработанные часы.',uk:'Для працівників, призначених на цей майданчик, зокрема з агенцій. Графік не записує відпрацьовані години.',en:'For workers assigned to this worksite, including agency workers. The schedule does not record hours worked.'};
type FactoryPlanningSite={id:string;members:string[]};
const UUID=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const TIME=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function scheduleAudience(context:TeamContext,site:string,factorySite?:FactoryPlanningSite){
 if(factorySite){
  if(context.role!=='factory_admin'||context.factoryScheduleWrite!==true||factorySite.id!==site||!context.sites.some(w=>w.id===site))return [];
  const assigned=new Set(factorySite.members);
  return [...new Set(context.recipients.filter(r=>r.role==='worker'&&UUID.test(r.id)&&assigned.has(r.id)&&r.worksiteIds.includes(site)).map(r=>r.id))];
 }
 if(context.role!=='agency_admin'||context.agencyScheduleWrite!==true||!context.sites.some(w=>w.canPlan===true&&w.id===site))return [];
 const workers=context.recipients.filter(r=>r.role==='worker'&&r.organizationId===context.organizationId&&UUID.test(r.id)&&r.worksiteIds.includes(site));
 return [...new Set(workers.map(r=>r.id))];
}
const warsawMinute=()=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Warsaw',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
const future=(date:string,time:string)=>date>warsawTeamDay()||date===warsawTeamDay()&&time>warsawMinute();
export const editableAgencyPlan=(context:TeamContext,entry:TeamEntry)=>context.agencyScheduleWrite===true&&entry.kind==='schedule'&&entry.outgoing&&entry.state==='active'&&
 !!entry.siteId&&context.sites.some(s=>s.id===entry.siteId&&s.canPlan===true)&&future(String(entry.payload.localDate),String(entry.payload.startTime));

export function AgencyScheduleForm({context,workerLabel,language,factorySite,editOnly=false}:{context:TeamContext;workerLabel:(id:string)=>string;language:string;factorySite?:FactoryPlanningSite;editOnly?:boolean}){
 const c=formCopy[language as keyof typeof formCopy]??formCopy.en;
 const sites=factorySite?context.sites.filter(s=>s.id===factorySite.id):context.sites.filter(s=>s.canPlan===true);
 const enabled=factorySite?context.role==='factory_admin'&&context.factoryScheduleWrite===true:context.role==='agency_admin'&&context.agencyScheduleWrite===true;
 const editable=(e:TeamEntry)=>factorySite?enabled&&e.kind==='schedule'&&e.outgoing&&e.sender===context.membershipId&&e.state==='active'&&
  e.siteId===factorySite.id&&future(String(e.payload.localDate),String(e.payload.startTime)):editableAgencyPlan(context,e);
 const [site,Site]=useState(()=>sites.length===1?sites[0].id:''),[date,DateInput]=useState(warsawTeamDay),[start,Start]=useState('08:00'),[end,End]=useState('16:00');
 const [selected,Selected]=useState<string[]>([]),[query,Query]=useState(''),[edit,Edit]=useState<TeamEntry>(),[pending,Pending]=useState(false),[notice,Notice]=useState({ok:true,text:''});
 const active=useRef(false),attempt=useRef<{signature:string;id:string}|undefined>(undefined);
 const eligible=scheduleAudience(context,site,factorySite);
 const chosen=selected.filter(id=>eligible.includes(id));
 const shown=eligible.map(id=>({id,label:workerLabel(id)})).filter(w=>w.label.toLocaleLowerCase(language).includes(query.trim().toLocaleLowerCase(language)))
   .sort((a,b)=>a.label.localeCompare(b.label,language)||a.id.localeCompare(b.id));
 const saved=context.entries.filter(editable).map(entry=>({entry,id:entry.id,localDate:String(entry.payload.localDate),startTime:String(entry.payload.startTime),planBatchId:entry.payload.planBatchId}));
 const toggle=(id:string)=>Selected(v=>v.includes(id)?v.filter(x=>x!==id):[...new Set([...v.filter(x=>eligible.includes(x)),id])].slice(0,100));
 function reset(){
  Edit(undefined);Selected([]);Query('');Site(sites.length===1?sites[0].id:'');DateInput(warsawTeamDay());Start('08:00');End('16:00');
 }
 function selectEdit(e:TeamEntry){
  Edit(e);Site(e.siteId!);DateInput(String(e.payload.localDate));Start(String(e.payload.startTime));End(String(e.payload.endTime));Notice({ok:true,text:''});
 }
 async function write(action:'schedule'|'update-plan'|'cancel',body:unknown){
  if(active.current)return;
  active.current=true;Pending(true);Notice({ok:true,text:''});
  const signature=JSON.stringify([action,body]);
  const id=attempt.current?.signature===signature?attempt.current.id:crypto.randomUUID();
  attempt.current={signature,id};
  const controller=new AbortController(),timeout=window.setTimeout(()=>controller.abort(),12000);
  try{
   await teamCall(context.organizationId,action,{...body as object,operationId:id},controller.signal);
   attempt.current=undefined;if(action!=='cancel'||edit)reset();
   Notice({ok:true,text:action==='cancel'?c.cancelled:c.saved});changed();
  }catch{Notice({ok:false,text:c.failure})}
  finally{clearTimeout(timeout);active.current=false;Pending(false)}
 }
 async function submit(e:FormEvent){
  e.preventDefault();
  if(editOnly&&!edit||!cleanTeamDay(date)||!TIME.test(start)||!TIME.test(end)||start===end||!future(date,start)||!(edit?editable(edit):chosen.length)){
   Notice({ok:false,text:c.invalid});return;
  }
  const payload={localDate:date,startTime:start,endTime:end};
  await (edit?write('update-plan',{id:edit.id,revision:edit.revision,payload}):write('schedule',{siteId:site,recipients:[...chosen].sort(),payload}));
 }
 if(!enabled||!sites.length||editOnly&&!saved.length&&!edit)return null;
 return <section className="notice-box agency-schedule-editor" aria-label={editOnly?c.edit:c.title}>
  {!editOnly&&<><h2>{c.title}</h2><p>{factorySite?factoryHints[language as keyof typeof factoryHints]??factoryHints.en:c.hint}</p></>}
  {(!editOnly||edit)&&<form className="auth-form" onSubmit={submit} aria-busy={pending}>
   <fieldset disabled={pending}>
    {!factorySite&&<label className="field-label">{c.site}<select value={site} required disabled={!!edit} onChange={e=>{Site(e.target.value);Selected([]);Query('')}}>
     <option value="">{c.choose}</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
    </select></label>}
    <div className="agency-schedule-times">
     <label className="field-label">{c.date}<input required type="date" min={warsawTeamDay()} value={date} onChange={e=>DateInput(e.target.value)}/></label>
     <label className="field-label">{c.start}<input required type="time" value={start} onChange={e=>Start(e.target.value)}/></label>
     <label className="field-label">{c.end}<input required type="time" value={end} onChange={e=>End(e.target.value)}/></label>
    </div>
    {TIME.test(start)&&TIME.test(end)&&end<start&&<p>{c.overnight}</p>}
    {site&&!edit&&<fieldset className="agency-schedule-audience"><legend>{c.workers}</legend>
     <label className="field-label">{c.search}<input type="search" value={query} onChange={e=>Query(e.target.value)}/></label>
     <div className="form-actions"><button type="button" className="button button--outline" disabled={!shown.length} onClick={()=>Selected([...new Set([...chosen,...shown.map(w=>w.id)])].slice(0,100))}>{c.all}</button><button type="button" className="button button--outline" disabled={!chosen.length} onClick={()=>Selected([])}>{c.clear}</button></div>
     <p>{c.limit.replace('{n}',String(chosen.length))}</p>
     {!shown.length?<p>{c.none}</p>:<ul>{shown.map(w=><li key={w.id}><label><input type="checkbox" checked={chosen.includes(w.id)} disabled={chosen.length>=100&&!chosen.includes(w.id)} onChange={()=>toggle(w.id)}/>{w.label}</label></li>)}</ul>}
    </fieldset>}
    <div className="form-actions"><button className="button button--primary" disabled={!edit&&!chosen.length}>{edit?c.change:c.save}</button>
     {edit&&<button type="button" className="button button--outline" onClick={reset}>{editOnly?c.clear:c.stop}</button>}</div>
   </fieldset>
  </form>}
  {notice.text&&<p role={notice.ok?'status':'alert'}>{notice.text}</p>}
  <ScheduleWeekPager rows={saved} language={language} empty={null} renderProgram={program=><ul className="agency-schedule-own">{program.rows.map(({entry:e})=><li key={e.id}>
   <span>{e.payload.localDate} · {e.payload.startTime}–{e.payload.endTime}</span>
   <div className="form-actions"><button type="button" className="button button--outline" disabled={pending} onClick={()=>selectEdit(e)}>{c.edit}</button>
   <button type="button" className="button button--outline" disabled={pending||!!edit} onClick={()=>{if(window.confirm(c.ask))void write('cancel',{id:e.id,revision:e.revision})}}>{c.cancel}</button></div>
  </li>)}</ul>}/>
 </section>;
}
