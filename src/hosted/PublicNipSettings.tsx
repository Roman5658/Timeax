import './public-nip-settings.css';
import {useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {useTranslation} from 'react-i18next';

const words={
 pl:['Wyszukiwanie po NIP','Pokaż na publicznej stronie Timeax','Publikuje nazwę firmy i adres widoczny także bez logowania. Domyślnie wyłączone.','Wyszukiwanie i zgłoszenia pracowników','Pozwala pracownikom znaleźć tę lokalizację i wysłać zgłoszenie. Nie włącza publicznej widoczności.','Adres firmowy','Zgadzam się na publiczne wyświetlenie tej nazwy i tego adresu.','Opublikuj','Anuluj','Zapisano.','Nie udało się zmienić ustawień. Spróbuj ponownie.','Opublikuj wyłącznie adres miejsca pracy, nie adres prywatny.'],
 ru:['Поиск по NIP','Показывать на главной Timeax','Публикует название и адрес компании даже для тех, кто не вошёл. По умолчанию выключено.','Поиск и заявки работников','Позволяет работникам найти эту локацию и подать заявку. Не включает публичный показ.','Рабочий адрес','Я согласен опубликовать название и указанный адрес.','Опубликовать','Отмена','Сохранено.','Не удалось изменить настройку. Попробуй ещё раз.','Укажи рабочий адрес, не личный адрес.'],
 uk:['Пошук за NIP','Показувати на головній Timeax','Назва й адреса компанії доступні без входу. Типово вимкнено.','Пошук і заявки працівників','Дозволяє знайти цю локацію та подати заявку. Не вмикає публічний показ.','Робоча адреса','Я погоджуюся оприлюднити назву й цю адресу.','Опублікувати','Скасувати','Збережено.','Не вдалося змінити налаштування. Спробуй ще раз.','Укажи робочу, а не особисту адресу.'],
 en:['NIP search','Show on the Timeax homepage','Publishes your company name and address to visitors without sign-in. Off by default.','Worker search and applications','Lets workers find this location and apply. Does not publish the location.','Business address','I agree to publish this name and address.','Publish','Cancel','Saved.','Could not update this setting. Try again.','Use a work address, not a private address.'],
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
 const toggle=(s:Site)=>{
  if(s.published){void save('unpublish',{worksiteId:s.id});return}
  D({siteId:s.id,address:s.businessAddress,confirmed:false});R(undefined);
 };
 const submit=(e:FormEvent)=>{e.preventDefault();if(draft?.confirmed&&draft.address.trim().length>=5)
  void save('publish',{worksiteId:draft.siteId,address:draft.address.trim(),confirmed:true})};
 return settings?<section className="dashboard-panel public-nip-settings" aria-labelledby={id} aria-busy={busy}>
  <h2 id={id}>{c[0]}</h2>
  {settings.sites.map(s=><div key={s.id}>
   <label className="field-label"><span><input className="public-nip-switch" type="checkbox" role="switch" checked={s.published} disabled={busy||!s.published&&!settings.publicEligible} onChange={()=>toggle(s)}/> {c[1]}{settings.sites.length>1?' · '+s.name:''}</span><small>{c[2]}</small></label>
   {draft?.siteId===s.id&&<form className="auth-form" onSubmit={submit}>
    <label className="field-label">{c[5]}<input value={draft.address} minLength={5} maxLength={310} required readOnly={s.fixedAddress} onChange={e=>D({...draft,address:e.target.value})}/><small>{c[11]}</small></label>
    <label><input type="checkbox" checked={draft.confirmed} required onChange={e=>D({...draft,confirmed:e.target.checked})}/> {c[6]}</label>
    <div className="form-actions"><button className="button button--primary" disabled={busy||!draft.confirmed||draft.address.trim().length<5}>{c[7]}</button><button type="button" className="button button--outline" disabled={busy} onClick={()=>D(undefined)}>{c[8]}</button></div>
   </form>}
  </div>)}
  <label className="field-label"><span><input className="public-nip-switch" type="checkbox" role="switch" checked={settings.workerSearchEnabled} disabled={busy||!settings.publicEligible} onChange={e=>void save('worker-search',{enabled:e.target.checked})}/> {c[3]}</span><small>{c[4]}</small></label>
  {result&&<p role={result==='error'?'alert':'status'}>{c[result==='error'?10:9]}</p>}
 </section>:result==='error'?<p role="status">{c[10]}</p>:null;
}
