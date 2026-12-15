import './public-nip-settings.css';
import {useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {useTranslation} from 'react-i18next';

const words={
 pl:['Wyszukiwanie po NIP','Wyszukiwanie publiczne na stronie Timeax','Goście bez logowania zobaczą nazwę firmy i wybrany adres.','Wyszukiwanie podczas rejestracji pracownika','Pracownik może znaleźć firmę po NIP i wysłać zgłoszenie. Po wyłączeniu nadal możesz zapraszać pracowników.','Adres firmowy','Zgadzam się na publiczne wyświetlenie nazwy i tego adresu.','Opublikuj','Anuluj','Zapisano.','Nie udało się zmienić ustawień. Spróbuj ponownie.','Podaj adres miejsca pracy, nie adres prywatny.','Wybierz miejsce pracy','Dodaj miejsce pracy w panelu, aby włączyć publiczne wyszukiwanie.','Ta lokalizacja nie może włączyć wyszukiwania.','Włączone','Wyłączone','Biuro agencji'],
 ru:['Поиск по NIP','Глобальный поиск на главной Timeax','Название и выбранный адрес видны посетителям без входа.','Поиск при регистрации работника','Работник может найти компанию по NIP и подать заявку. Если выключить, приглашения продолжат работать.','Рабочий адрес','Разрешаю публиковать название и указанный адрес.','Опубликовать','Отмена','Сохранено.','Не удалось изменить настройку. Попробуй ещё раз.','Укажи рабочий адрес, не личный адрес.','Выбери рабочую площадку','Чтобы включить глобальный поиск, сначала добавь рабочую площадку.','Для этого кабинета поиск пока недоступен.','Включён','Выключен','Офис агентства'],
 uk:['Пошук за NIP','Глобальний пошук на головній Timeax','Назву та вибрану адресу видно відвідувачам без входу.','Пошук під час реєстрації працівника','Працівник може знайти компанію за NIP і подати заявку. Після вимкнення запрошення продовжать працювати.','Робоча адреса','Дозволяю оприлюднити назву й цю адресу.','Опублікувати','Скасувати','Збережено.','Не вдалося змінити налаштування. Спробуй ще раз.','Укажи робочу, а не особисту адресу.','Вибери робочий майданчик','Щоб увімкнути глобальний пошук, спочатку додай робочий майданчик.','Для цього кабінету пошук поки недоступний.','Увімкнено','Вимкнено','Офіс агенції'],
 en:['NIP search','Public search on the Timeax homepage','Visitors without an account can see the company name and selected address.','Search during worker registration','Workers can find the company by NIP and apply. Direct invitations still work when this is off.','Business address','I agree to publish this name and address.','Publish','Cancel','Saved.','Could not update this setting. Try again.','Use a work address, not a private address.','Choose a worksite','Add a worksite to turn on public search.','Search is not available for this workspace.','On','Off','Agency office'],
} as const;
type Site={id:string;name:string;published:boolean;businessAddress:string;fixedAddress:boolean};
type Settings={organizationId:string;publicEligible:boolean;workerSearchEnabled:boolean;sites:Site[]};
const endpoint='/api/timeax/company/nip-visibility';
export function PublicNipSettings({organizationId}:{organizationId:string}){
 const {i18n}=useTranslation(),c=words[i18n.resolvedLanguage?.split('-')[0] as keyof typeof words]??words.en;
 const [settings,S]=useState<Settings>(),[draft,D]=useState<{siteId:string;address:string;confirmed:boolean}>(),[busy,B]=useState(false),[result,R]=useState<'saved'|'error'>();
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
  try{const v=await call(action,extra,a.signal);if(!a.signal.aborted&&v){S(v);D(undefined);R('saved')}}
  catch{if(!a.signal.aborted)R('error')}finally{lock.current=false;if(!a.signal.aborted)B(false)}
 }
 const published=settings?.sites.filter(s=>s.published)??[],publicOn=published.length>0;
 const choose=(siteId:string)=>{
  const s=settings?.sites.find(x=>x.id===siteId);
  D({siteId:s?.id??'',address:s?.businessAddress??'',confirmed:false});
 };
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
  if(draft){D(undefined);return}
  choose(settings?.sites.length===1?settings.sites[0].id:'');
 };
 const selected=settings?.sites.find(x=>x.id===draft?.siteId);
 const canSubmit=!!(selected&&draft?.confirmed&&draft.address.trim().length>=5);
 const submit=(e:FormEvent)=>{e.preventDefault();if(canSubmit&&draft)
  void save('publish',{worksiteId:draft.siteId,address:draft.address.trim(),confirmed:true})};
 return settings?<section className="dashboard-panel public-nip-settings" aria-labelledby={id} aria-busy={busy}>
  <h2 id={id}>{c[0]}</h2>
  <div className="public-nip-row">
   <label htmlFor={id+'-public'} className="public-nip-row__text">
    <strong>{c[1]}</strong><small id={id+'-public-help'}>{c[2]}{!settings.publicEligible?' '+c[14]:!settings.sites.length?' '+c[13]:''}</small>
   </label>
   <span className="public-nip-row__control">
    <input id={id+'-public'} aria-describedby={id+'-public-help'} className="public-nip-switch" type="checkbox" role="switch" checked={publicOn} disabled={busy||!publicOn&&(!settings.publicEligible||settings.sites.length===0)} onChange={switchPublic}/>
    <small aria-hidden="true">{c[publicOn?15:16]}</small>
   </span>
  </div>
  {draft&&<form className="auth-form public-nip-consent" onSubmit={submit}>
   {settings.sites.length>1&&<label className="field-label">{c[12]}<select value={draft.siteId} onChange={e=>choose(e.target.value)} required>
    <option value="">{c[12]}</option>{settings.sites.map(s=><option key={s.id} value={s.id}>{s.id===organizationId?c[17]:s.name}</option>)}
   </select></label>}
   {selected&&<><label className="field-label">{c[5]}<input value={draft.address} minLength={5} maxLength={310} required readOnly={selected.fixedAddress} onChange={e=>D({...draft,address:e.target.value,confirmed:false})}/><small>{c[11]}</small></label>
   <label><input type="checkbox" checked={draft.confirmed} required onChange={e=>D({...draft,confirmed:e.target.checked})}/> {c[6]}</label></>}
   <div className="form-actions"><button className="button button--primary" disabled={busy||!canSubmit}>{c[7]}</button><button type="button" className="button button--outline" disabled={busy} onClick={()=>D(undefined)}>{c[8]}</button></div>
  </form>}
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
