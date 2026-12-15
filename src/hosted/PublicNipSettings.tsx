import './public-nip-settings.css';
import {useEffect,useId,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';

const words={
 pl:['Wyszukiwanie po NIP','Wyszukiwanie publiczne na stronie Timeax','Goście bez logowania zobaczą nazwę firmy i wybrany adres.','Wyszukiwanie podczas rejestracji pracownika','Pracownik może znaleźć firmę po NIP i wysłać zgłoszenie. Po wyłączeniu nadal możesz zapraszać pracowników.','Adres firmowy','Zgadzam się na publiczne wyświetlenie nazwy i tego adresu.','Opublikuj','Anuluj','Zapisano.','Nie udało się zmienić ustawień. Spróbuj ponownie.','Podaj adres miejsca pracy, nie adres prywatny.','Wybierz miejsce pracy','Najpierw zapisz adres firmy w ustawieniach tego panelu.','Ta lokalizacja nie może włączyć wyszukiwania.','Włączone','Wyłączone','Biuro agencji'],
 ru:['Поиск по NIP','Глобальный поиск на главной Timeax','Название и выбранный адрес видны посетителям без входа.','Поиск при регистрации работника','Работник может найти компанию по NIP и подать заявку. Если выключить, приглашения продолжат работать.','Рабочий адрес','Разрешаю публиковать название и указанный адрес.','Опубликовать','Отмена','Сохранено.','Не удалось изменить настройку. Попробуй ещё раз.','Укажи рабочий адрес, не личный адрес.','Выбери рабочую площадку','Чтобы включить глобальный поиск, сначала сохрани рабочий адрес в настройках кабинета.','Для этого кабинета поиск пока недоступен.','Включён','Выключен','Офис агентства'],
 uk:['Пошук за NIP','Глобальний пошук на головній Timeax','Назву та вибрану адресу видно відвідувачам без входу.','Пошук під час реєстрації працівника','Працівник може знайти компанію за NIP і подати заявку. Після вимкнення запрошення продовжать працювати.','Робоча адреса','Дозволяю оприлюднити назву й цю адресу.','Опублікувати','Скасувати','Збережено.','Не вдалося змінити налаштування. Спробуй ще раз.','Укажи робочу, а не особисту адресу.','Вибери робочий майданчик','Щоб увімкнути глобальний пошук, спочатку збережи робочу адресу в налаштуваннях.','Для цього кабінету пошук поки недоступний.','Увімкнено','Вимкнено','Офіс агенції'],
 en:['NIP search','Public search on the Timeax homepage','Visitors without an account can see the company name and selected address.','Search during worker registration','Workers can find the company by NIP and apply. Direct invitations still work when this is off.','Business address','I agree to publish this name and address.','Publish','Cancel','Saved.','Could not update this setting. Try again.','Use a work address, not a private address.','Choose a worksite','Save this workspace’s business address in settings to turn on public search.','Search is not available for this workspace.','On','Off','Agency office'],
} as const;
type Site={id:string;name:string;published:boolean;businessAddress:string;fixedAddress:boolean};
type Settings={organizationId:string;publicEligible:boolean;workerSearchEnabled:boolean;sites:Site[]};
const endpoint='/api/timeax/company/nip-visibility';
export function PublicNipSettings({organizationId}:{organizationId:string}){
 const {i18n}=useTranslation(),c=words[i18n.resolvedLanguage?.split('-')[0] as keyof typeof words]??words.en;
 const [settings,S]=useState<Settings>(),[busy,B]=useState(false),[result,R]=useState<'saved'|'error'>();
 const id=useId(),lock=useRef(false),write=useRef<AbortController|undefined>(undefined);
 const call=async(action:string,extra:Record<string,unknown>,signal:AbortSignal)=>{
  const r=await fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({action,input:{organizationId,...extra}})});
  if(r.status===404&&action==='get')return;
  if(!r.ok||r.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error('unavailable');
  const v=await r.json() as Settings;
  if(v?.organizationId!==organizationId||!Array.isArray(v.sites)||typeof v.workerSearchEnabled!=='boolean'||typeof v.publicEligible!=='boolean')throw Error('unavailable');
  return v;
 };
 useEffect(()=>{
  const a=new AbortController();void call('get',{},a.signal).then(v=>{if(!a.signal.aborted)S(v)}).catch(()=>{if(!a.signal.aborted)R('error')});
  return()=>{a.abort();write.current?.abort()};
 },[organizationId]);
 async function save(action:string,extra:Record<string,unknown>){
  if(lock.current)return;lock.current=true;const a=new AbortController();write.current=a;B(true);R(undefined);
  try{const v=await call(action,extra,a.signal);if(!a.signal.aborted&&v){S(v);R('saved')}}
  catch{if(!a.signal.aborted)R('error')}finally{lock.current=false;if(!a.signal.aborted)B(false)}
 }
 const published=settings?.sites.filter(s=>s.published)??[],publicOn=published.length>0;
 const candidate=settings?.sites.find(s=>s.id===organizationId)??(settings?.sites.length===1?settings.sites[0]:undefined);
 const publicAddress=candidate?.businessAddress?.trim()??'';
 const readyToPublish=!!candidate&&publicAddress.length>=5;
 async function unpublish(){
  if(lock.current)return;lock.current=true;const a=new AbortController();write.current=a;B(true);R(undefined);
  try{
   for(const s of published){const v=await call('unpublish',{worksiteId:s.id},a.signal);if(v&&!a.signal.aborted)S(v)}
   if(!a.signal.aborted)R('saved');
  }catch{
   if(!a.signal.aborted){R('error');try{const v=await call('get',{},a.signal);if(v&&!a.signal.aborted)S(v)}catch{}}
  }finally{lock.current=false;if(!a.signal.aborted)B(false)}
 }
 const switchPublic=()=>{
  R(undefined);
  if(publicOn){void unpublish();return}
  if(readyToPublish&&candidate)void save('publish',{worksiteId:candidate.id,address:publicAddress,confirmed:true});
 };
 return settings?<section className="dashboard-panel public-nip-settings" aria-labelledby={id} aria-busy={busy}>
  <h2 id={id}>{c[0]}</h2>
  <div className="public-nip-row">
   <label htmlFor={id+'-public'} className="public-nip-row__text">
    <strong>{c[1]}</strong><small id={id+'-public-help'}>{c[2]}{!settings.publicEligible?' '+c[14]:!readyToPublish&&!publicOn?' '+c[13]:publicAddress?' '+publicAddress:''}</small>
   </label>
   <span className="public-nip-row__control">
    <input id={id+'-public'} aria-describedby={id+'-public-help'} className="public-nip-switch" type="checkbox" role="switch" checked={publicOn} disabled={busy||!publicOn&&(!settings.publicEligible||!readyToPublish)} onChange={switchPublic}/>
    <small aria-hidden="true">{c[publicOn?15:16]}</small>
   </span>
  </div>
  <div className="public-nip-row">
   <label htmlFor={id+'-worker'} className="public-nip-row__text"><strong>{c[3]}</strong><small id={id+'-worker-help'}>{c[4]}{!settings.publicEligible?' '+c[14]:''}</small></label>
   <span className="public-nip-row__control">
    <input id={id+'-worker'} aria-describedby={id+'-worker-help'} className="public-nip-switch" type="checkbox" role="switch" checked={settings.workerSearchEnabled} disabled={busy||!settings.publicEligible} onChange={e=>void save('worker-search',{enabled:e.target.checked})}/>
    <small aria-hidden="true">{c[settings.workerSearchEnabled?15:16]}</small>
   </span>
  </div>
  {result&&<p role={result==='error'?'alert':'status'}>{c[result==='error'?10:9]}</p>}
 </section>:result==='error'?<p role="status">{c[10]}</p>:null;
}
