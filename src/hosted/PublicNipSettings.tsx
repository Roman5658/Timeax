import './public-nip-settings.css';
import {useEffect,useId,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {readWithRetry,retryableStatus,TemporaryReadError} from './retry-read';
import {useAutoRetryWake} from './auto-retry';

const words={
 pl:['Wyszukiwanie po NIP','Wyszukiwanie na stronie głównej','Nazwa i adres widoczne bez logowania.','Przy rejestracji pracownika','Zgłoszenia po NIP. Zaproszenia działają też po wyłączeniu.','Adres firmowy','Zgadzam się na publiczne wyświetlenie nazwy i tego adresu.','Opublikuj','Anuluj','Zapisano.','Nie udało się zmienić ustawień. Spróbuj ponownie.','Podaj adres miejsca pracy, nie adres prywatny.','Wybierz miejsce pracy','Najpierw zapisz adres firmy w ustawieniach.','Ta lokalizacja nie może włączyć wyszukiwania.','Włączone','Wyłączone','Biuro agencji'],
 ru:['Поиск по NIP','Поиск на главной','Название и адрес видны без входа.','При регистрации работника','Заявки по NIP. Если выключить, приглашения работают.','Рабочий адрес','Разрешаю публиковать название и указанный адрес.','Опубликовать','Отмена','Сохранено.','Не удалось изменить настройку. Попробуй ещё раз.','Укажи рабочий адрес, не личный адрес.','Выбери рабочую площадку','Сначала сохрани рабочий адрес в настройках.','Поиск здесь недоступен.','Включён','Выключен','Офис агентства'],
 uk:['Пошук за NIP','Пошук на головній','Назву й адресу видно без входу.','Під час реєстрації працівника','Заявки за NIP. Запрошення працюють і після вимкнення.','Робоча адреса','Дозволяю оприлюднити назву й цю адресу.','Опублікувати','Скасувати','Збережено.','Не вдалося змінити налаштування. Спробуй ще раз.','Укажи робочу, а не особисту адресу.','Вибери робочий майданчик','Спочатку збережи робочу адресу в налаштуваннях.','Для цього кабінету пошук поки недоступний.','Увімкнено','Вимкнено','Офіс агенції'],
 en:['NIP search','Homepage search','Name and address visible without signing in.','During worker registration','Applications by NIP. Invitations still work when off.','Business address','I agree to publish this name and address.','Publish','Cancel','Saved.','Could not update this setting. Try again.','Use a work address, not a private address.','Choose a worksite','Save the business address in settings first.','Search is not available for this workspace.','On','Off','Agency office'],
} as const;
type Site={id:string;name:string;published:boolean;businessAddress:string;fixedAddress:boolean};
type Settings={organizationId:string;publicEligible:boolean;workerSearchEnabled:boolean;sites:Site[]};
const endpoint='/api/timeax/company/nip-visibility';
export function PublicNipSettings({organizationId}:{organizationId:string}){
 const {i18n}=useTranslation(),c=words[i18n.resolvedLanguage?.split('-')[0] as keyof typeof words]??words.en;
 const [settings,S]=useState<Settings>(),[busy,B]=useState(false),[result,R]=useState<'saved'|'error'>(),[loadRound,setLoadRound]=useState(0),[loadFailed,setLoadFailed]=useState(false);
 const id=useId(),lock=useRef(false),write=useRef<AbortController|undefined>(undefined);
 const call=async(action:string,extra:Record<string,unknown>,signal:AbortSignal)=>{
  const r=await fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({action,input:{organizationId,...extra}})});
  if(r.status===404&&action==='get')return;
  if(retryableStatus(r.status))throw new TemporaryReadError(r.status);
  if(!r.ok)throw Error(r.status===401?'login':r.status===403?'denied':r.status===400?'invalid':'unavailable');
  if(r.headers.get('content-type')?.split(';')[0]!=='application/json')throw new TemporaryReadError(undefined,'invalid-response');
  const v=await r.json() as Settings;
  if(v?.organizationId!==organizationId||!Array.isArray(v.sites)||typeof v.workerSearchEnabled!=='boolean'||typeof v.publicEligible!=='boolean')throw Error('unavailable');
  return v;
 };
 useEffect(()=>{
  const a=new AbortController();
  void readWithRetry(signal=>call('get',{},signal),a.signal,4)
   .then(v=>{if(!a.signal.aborted){S(v);setLoadFailed(false)}})
   .catch(()=>{if(!a.signal.aborted)setLoadFailed(true)});
  return()=>{a.abort();write.current?.abort()};
 // call closes over the organization identity only.
 },[organizationId,loadRound]);
 useAutoRetryWake(loadFailed&&!settings,loadRound,()=>setLoadRound(n=>n+1));
 async function save(action:string,extra:Record<string,unknown>){
  if(lock.current)return;lock.current=true;const a=new AbortController();write.current=a;B(true);R(undefined);
  try{const v=await readWithRetry(signal=>call(action,extra,signal),a.signal,2);if(!a.signal.aborted&&v){S(v);R('saved')}}
  catch{if(!a.signal.aborted)R('error')}finally{lock.current=false;if(!a.signal.aborted)B(false)}
 }
 const published=settings?.sites.filter(s=>s.published)??[],publicOn=published.length>0;
 const candidate=settings?.sites.find(s=>s.id===organizationId)??(settings?.sites.length===1?settings.sites[0]:undefined);
 const publicAddress=candidate?.businessAddress?.trim()??'';
 const readyToPublish=!!candidate&&publicAddress.length>=5;
 async function unpublish(){
  if(lock.current)return;lock.current=true;const a=new AbortController();write.current=a;B(true);R(undefined);
  try{
   for(const s of published){const v=await readWithRetry(signal=>call('unpublish',{worksiteId:s.id},signal),a.signal,2);if(v&&!a.signal.aborted)S(v)}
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
 return settings?<section className="public-nip-settings" aria-labelledby={id} aria-busy={busy}>
  <h2 id={id}>{c[0]}</h2>
  <div className="public-nip-settings__cards">
   <label htmlFor={id+'-public'} className="public-nip-row">
    <span className="public-nip-row__text"><strong id={id+'-public-name'}>{c[1]}</strong><small id={id+'-public-help'}>{c[2]}{!settings.publicEligible?' '+c[14]:!readyToPublish&&!publicOn?' '+c[13]:publicAddress?' '+publicAddress:''}</small></span>
    <input id={id+'-public'} aria-labelledby={id+'-public-name'} aria-describedby={id+'-public-help'} className="public-nip-switch" type="checkbox" role="switch" checked={publicOn} disabled={busy||!publicOn&&(!settings.publicEligible||!readyToPublish)} onChange={switchPublic}/>
   </label>
   <label htmlFor={id+'-worker'} className="public-nip-row">
    <span className="public-nip-row__text"><strong id={id+'-worker-name'}>{c[3]}</strong><small id={id+'-worker-help'}>{c[4]}{!settings.publicEligible?' '+c[14]:''}</small></span>
    <input id={id+'-worker'} aria-labelledby={id+'-worker-name'} aria-describedby={id+'-worker-help'} className="public-nip-switch" type="checkbox" role="switch" checked={settings.workerSearchEnabled} disabled={busy||!settings.publicEligible} onChange={e=>void save('worker-search',{enabled:e.target.checked})}/>
   </label>
  </div>
  {result&&<p role={result==='error'?'alert':'status'}>{c[result==='error'?10:9]}</p>}
 </section>:result==='error'?<p role="status">{c[10]}</p>:null;
}
