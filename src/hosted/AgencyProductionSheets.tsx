import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {FactoryReceiptPayrollRatePanel} from './FactoryReceiptPayrollRatePanel';
import {minutesLabel} from './timecards';
import {loadAgencySiteSheet,loadAgencySiteSheets,previewAgencySiteSheet,saveAgencySiteSheet,type AgencySiteCursor,type AgencySiteScope,type AgencySitePreview,type SavedAgencySiteSheet} from './agency-site-sheets';

const translations={
ru:['Сохранённые табели по производствам','Производство','Выбери одно производство, чтобы сохранить отдельный табель.','Сохранить табель производства','Табель сохранён.','Проверить перед сохранением','Есть часы, которые ещё нужно подтвердить.','За этот месяц пока ничего не сохранено.','Нет подтверждённых часов для сохранения.','Не удалось загрузить или сохранить табель. Проверь актуальные данные.','Работники','Часы','Предыдущие 10','Следующие 10','Открыть месячные расчётки по этим работникам','Ставка индивидуальная за месяц. В расчётку войдут подтверждённые часы со всех производств.','Часы изменились. Проверь табель перед сохранением.'],
pl:['Zapisane ewidencje według zakładu','Zakład','Wybierz jeden zakład, żeby zapisać osobną ewidencję.','Zapisz ewidencję zakładu','Zapisano ewidencję.','Sprawdź przed zapisaniem','Pozostały godziny do zatwierdzenia.','Brak zapisów w tym miesiącu.','Brak zatwierdzonych godzin do zapisania.','Nie udało się wczytać lub zapisać ewidencji. Sprawdź aktualne dane.','Pracownicy','Godziny','Poprzednie 10','Następne 10','Otwórz miesięczne paski wybranych pracowników','Indywidualna stawka dotyczy całego miesiąca. Pasek uwzględnia zatwierdzone godziny ze wszystkich zakładów.','Godziny uległy zmianie. Sprawdź ewidencję przed zapisaniem.'],
uk:['Збережені табелі за виробництвами','Виробництво','Вибери одне виробництво, щоб зберегти окремий табель.','Зберегти табель виробництва','Табель збережено.','Перевірити перед збереженням','Деякі години ще потрібно підтвердити.','За цей місяць ще немає збережених табелів.','Немає підтверджених годин для збереження.','Не вдалося завантажити або зберегти табель. Перевір актуальні дані.','Працівники','Години','Попередні 10','Наступні 10','Відкрити місячні листки цих працівників','Індивідуальна ставка діє за місяць. До листка входять підтверджені години з усіх виробництв.','Години змінилися. Перевір табель перед збереженням.'],
en:['Saved timesheets by worksite','Worksite','Choose one worksite to save a separate timesheet.','Save worksite timesheet','Timesheet saved.','Review before saving','Some hours still need approval.','Nothing saved for this month yet.','No approved hours to save.','Could not load or save the timesheet. Check the latest data.','Workers','Hours','Previous 10','Next 10','Open monthly payslips for these workers','Each worker has an individual monthly rate. Payslips include approved hours from all worksites.','Hours changed. Review the current timesheet before saving.'],
} as const;
const words=(locale:string)=>translations[locale.split('-')[0] as keyof typeof translations]??translations.en;
const archiveWords=(locale:string)=>({
 ru:['Сохранить месячный табель / Архив','Сюда попадают сохранённые копии за месяц по выбранному производству. Отдельные табели, которые прислал завод, остаются в «Поступлениях».','Подготовить месячную копию'],
 pl:['Zapisz miesięczną ewidencję / Archiwum','Tu są zapisane miesięczne kopie dla wybranego zakładu. Poszczególne ewidencje przesłane przez zakład są w dostawach.','Przygotuj miesięczną kopię'],
 uk:['Зберегти місячний табель / Архів','Тут зберігаються місячні копії для вибраного виробництва. Окремі табелі з виробництва залишаються в надходженнях.','Підготувати місячну копію'],
 en:['Save monthly timesheet / Archive','This holds saved monthly copies for the selected worksite. Individual reports sent by the factory remain in deliveries.','Prepare monthly copy']
 } as const)[locale.split('-')[0] as keyof typeof translations]??['Save monthly timesheet / Archive','Saved monthly copies are separate from deliveries.','Prepare monthly copy'];


export function SaveAgencySiteSheet({organizationId,scope,workerIds,showRates,busy,onSaved,onBusyChange,monthlyCopy=false}:{monthlyCopy?:boolean;organizationId:string;scope:AgencySiteScope;workerIds:readonly string[];showRates:boolean;busy:boolean;onSaved:(id:string)=>void;onBusyChange:(value:boolean)=>void}){
 const {t,i18n}=useTranslation(),locale=i18n.resolvedLanguage||i18n.language||'pl',w=words(locale);
 const [data,setData]=useState<AgencySitePreview>(),[notice,setNotice]=useState<number>(),[checking,setChecking]=useState(false),[saving,setSaving]=useState(false);
 const request=useRef<AbortController|null>(null),operation=useRef<string|undefined>(undefined);
 useEffect(()=>()=>{request.current?.abort();request.current=null},[]);
 async function preview(){
  if(request.current||busy)return;
  const controller=new AbortController();request.current=controller;setChecking(true);setNotice(undefined);setData(undefined);
  try{
   const snap=await previewAgencySiteSheet(organizationId,scope,AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]));
   if(!controller.signal.aborted){setData(snap);operation.current=crypto.randomUUID()}
  }catch{if(!controller.signal.aborted)setNotice(9)}
  finally{if(request.current===controller){request.current=null;setChecking(false)}}
 }
 async function save(){
  if(request.current||busy||!data?.rows.length||data.pendingCount||!operation.current)return;
  const controller=new AbortController();request.current=controller;setSaving(true);onBusyChange(true);setNotice(undefined);
  try{
   const id=await saveAgencySiteSheet(organizationId,data,operation.current,AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]));
   if(!controller.signal.aborted){setNotice(4);setData(undefined);onSaved(id)}
  }catch(error){if(!controller.signal.aborted){const stale=error instanceof Error&&error.message==='conflict';setNotice(stale?16:9);if(stale)setData(undefined)}}
  finally{if(request.current===controller)request.current=null;setSaving(false);onBusyChange(false)}
 }
 return <section className="notice-box timecards-row" aria-busy={checking||saving}>
  {showRates&&workerIds.length>0&&<FactoryReceiptPayrollRatePanel organizationId={organizationId} month={scope.month} workerIds={workerIds} language={locale} busy={busy||saving||checking} onSavingChange={onBusyChange}/>}
  <button type="button" className="button button--outline" disabled={busy||checking||saving} onClick={()=>void preview()}>{monthlyCopy?archiveWords(locale)[2]:w[5]}</button>
  {checking&&<p role="status">{t('timecards.checking')}</p>}
  {data&&<div><strong>{data.worksiteName} · {data.month}</strong>
   <p>{w[10]}: {data.workerCount} · {w[11]}: {minutesLabel(data.paidMinutes)}</p>
   {data.pendingCount>0?<p role="status">{w[6]}</p>:data.rows.length?<button type="button" className="button button--primary" disabled={busy||saving} onClick={()=>void save()}>{w[3]}</button>:<p>{w[8]}</p>}
  </div>}
  {notice!==undefined&&<p role={notice===4?'status':'alert'}>{w[notice]}</p>}
 </section>;
}
export function ChooseOneSiteToSave(){const {i18n}=useTranslation();return <p className="muted-copy">{words(i18n.language)[2]}</p>}

export function AgencySiteSheetsHistory({organizationId,month,sites,revision,onOpen,busy,onSaving,onSaved}:{busy:boolean;onSaving:(value:boolean)=>void;onSaved:()=>void;organizationId:string;month:string;sites:readonly {id:string;name:string}[];revision:number;onOpen:(sheet:SavedAgencySiteSheet)=>void}){
 const {t,i18n}=useTranslation(),locale=i18n.resolvedLanguage||i18n.language||'pl',w=words(locale);
 const [open,setOpen]=useState(false),[site,setSite]=useState(''),[refresh,rerun]=useState(0);
 const selected=sites.some(s=>s.id===site)?site:sites[0]?.id,key=[organizationId,month,selected,revision,refresh].join(':');
 const [navigation,setNavigation]=useState<{key:string;cursors:(AgencySiteCursor|null)[]}>(),[data,setData]=useState<{request:string;page?:Awaited<ReturnType<typeof loadAgencySiteSheets>>;error?:true}>(),[readError,setReadError]=useState(false),[reading,setReading]=useState(false);
 const active=useRef<AbortController|null>(null);
 const cursors=navigation?.key===key?navigation.cursors:[null],before=cursors.at(-1)??null,requestKey=key+':'+(before?.id??'');
 const current=data?.request===requestKey?data:undefined;
 useEffect(()=>()=>active.current?.abort(),[]);
 useEffect(()=>{
  if(!open||!selected)return;
  const controller=new AbortController();
  void loadAgencySiteSheets(organizationId,selected,month,before,AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]))
   .then(page=>{if(!controller.signal.aborted)setData({request:requestKey,page})})
   .catch(()=>{if(!controller.signal.aborted)setData({request:requestKey,error:true})});
  return()=>controller.abort();
 },[open,organizationId,selected,month,requestKey]);
 if(!sites.length)return null;
 async function read(id:string){
  if(active.current)return;
  const controller=new AbortController();active.current=controller;setReading(true);setReadError(false);
  try{const item=await loadAgencySiteSheet(organizationId,id,AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]));
   if(!controller.signal.aborted&&item.worksiteId===selected&&item.month===month)onOpen(item);
  }catch{if(!controller.signal.aborted)setReadError(true)}
  finally{if(active.current===controller){active.current=null;setReading(false)}}
 }
 const ar=archiveWords(locale);
 return <details className="notice-box" onToggle={event=>setOpen(event.currentTarget.open)}>
  <summary>{ar[0]}</summary>
  {open&&<section className="timecards-row" aria-busy={reading||!current}>
   <p>{ar[1]}</p>
   <label className="field-label">{w[1]}<select value={selected??''} disabled={reading||busy} onChange={event=>{setSite(event.target.value);setReadError(false)}}>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   {selected&&<SaveAgencySiteSheet key={organizationId+':'+selected+':'+month} organizationId={organizationId}
    scope={{worksiteId:selected,month,selection:{type:'all'}}} workerIds={[]} showRates={false} monthlyCopy busy={reading||busy}
    onBusyChange={onSaving} onSaved={onSaved}/>}
   {!current&&<p role="status">{t('timecards.checking')}</p>}
   {(current?.error||readError)&&<p role="alert">{w[9]} <button type="button" className="button button--outline button--small" disabled={reading} onClick={()=>{setReadError(false);rerun(v=>v+1)}}>{t('timecards.refresh')}</button></p>}
   {current?.page?.items.length===0&&<p>{w[7]}</p>}
   {current?.page?.items.map(item=><article key={item.id} className="notice-box">
    <strong>{item.worksiteName} · {item.month}</strong>
    <p>{new Date(item.createdAt).toLocaleString(locale,{timeZone:'Europe/Warsaw'})} · {w[10]}: {item.workerCount} · {w[11]}: {minutesLabel(item.paidMinutes)}</p>
    <button type="button" className="button button--outline" disabled={reading} onClick={()=>void read(item.id)}>{t('timecards.open')}</button>
   </article>)}
   {(cursors.length>1||current?.page?.next)&&<nav className="form-actions" aria-label={w[0]}>
    <button type="button" className="button button--outline button--small" disabled={cursors.length<2||reading} onClick={()=>setNavigation({key,cursors:cursors.slice(0,-1)})}>{w[12]}</button>
    <button type="button" className="button button--outline button--small" disabled={!current?.page?.next||reading} onClick={()=>{if(current?.page?.next)setNavigation({key,cursors:[...cursors,current.page.next]})}}>{w[13]}</button>
   </nav>}
  </section>}
 </details>;
}
export function SavedAgencySiteActions({sheet,workerIds,busy,onSavingChange}:{sheet:SavedAgencySiteSheet;workerIds:string[];busy:boolean;onSavingChange:(saving:boolean)=>void}){
 const {i18n}=useTranslation(),locale=i18n.resolvedLanguage||i18n.language||'pl',w=words(locale);
 return <section className="timecards-row">
  <p>{w[15]}</p>
  <FactoryReceiptPayrollRatePanel organizationId={sheet.organizationId} month={sheet.month} workerIds={workerIds} language={locale} busy={busy} onSavingChange={onSavingChange}/>
  <Link className="button button--primary" to={'/workspace/'+sheet.organizationId+'/payslips?'+new URLSearchParams({factoryMonth:sheet.month,siteSheet:sheet.id})} aria-disabled={busy} onClick={event=>{if(busy)event.preventDefault()}}>{w[14]}</Link>
 </section>;
}
