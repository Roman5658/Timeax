import {useEffect,useId,useMemo,useRef,useState,type FormEvent} from 'react';
import {Link,useNavigate} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {MapPin,Plus} from 'lucide-react';
import './company-locations.css';
import {createWorkingRegistrationClient} from '../modules/auth/registration/contract/registration-client';
import {AuthAssistant} from './AuthAssistant';
import {SupportLink} from './RegistrationHelp';
import {normalizeEmailCode} from './registration-help';

const termsVersion='2026-11-27';
const copy={
 ru:['Локации','Добавить локацию','Название филиала','Город','Индекс','Улица и номер','Почта руководителя','Создать ссылку','Скопировать ссылку','Ссылка скопирована','Ожидают подключения','Отозвать','Подключение филиала','Отправить код','Код из письма','Подтвердить код','Новый пароль','Я принимаю условия','Открыть кабинет','Ссылка недоступна. Проверьте, что вошли с указанной в приглашении почтой.','Не удалось выполнить действие. Попробуйте ещё раз.','По этому адресу уже есть локация.'],
 pl:['Lokalizacje','Dodaj lokalizację','Nazwa oddziału','Miasto','Kod pocztowy','Ulica i numer','E-mail kierownika','Utwórz link','Kopiuj link','Link został skopiowany','Oczekujące zaproszenia','Cofnij','Aktywacja oddziału','Wyślij kod','Kod z wiadomości','Potwierdź kod','Nowe hasło','Akceptuję regulamin','Otwórz panel','Link jest niedostępny. Zaloguj się adresem wskazanym w zaproszeniu.','Nie udało się wykonać tej czynności. Spróbuj ponownie.','Lokalizacja o tym adresie już istnieje.'],
 en:['Locations','Add a location','Branch name','City','Postcode','Street and number','Manager email','Create link','Copy link','Link copied','Pending invitations','Revoke','Branch activation','Send code','Email code','Verify code','New password','I accept the terms','Open workspace','This link is unavailable. Use the email address named in the invitation.','Could not complete the action. Try again.','A location already uses this address.'],
 uk:['Локації','Додати локацію','Назва філії','Місто','Індекс','Вулиця та номер','Пошта керівника','Створити посилання','Скопіювати посилання','Посилання скопійовано','Очікують підключення','Відкликати','Підключення філії','Надіслати код','Код з листа','Підтвердити код','Новий пароль','Я приймаю умови','Відкрити кабінет','Посилання недоступне. Використайте адресу пошти із запрошення.','Не вдалося виконати дію. Спробуйте ще раз.','За цією адресою вже є локація.'],
} as const;
const visibilityCopy={
 ru:['Показывать адрес при поиске по NIP','Принимать заявки работников','Сохранить','Сохранено'],
 pl:['Pokazuj adres w wynikach wyszukiwania po NIP','Przyjmuj zgłoszenia pracowników','Zapisz','Zapisano'],
 en:['Show address in NIP search','Accept worker applications','Save','Saved'],
 uk:['Показувати адресу в пошуку за NIP','Приймати заявки працівників','Зберегти','Збережено'],
} as const;
const locationUi={
 ru:['Добавьте филиал с отдельным входом и табелем. NIP компании останется прежним.','Руководитель подтвердит почту и сам задаст пароль.','Закрыть','Ссылка для руководителя','Создаём ссылку…'],
 pl:['Dodaj oddział z osobnym logowaniem i ewidencją czasu pracy. NIP firmy pozostanie bez zmian.','Kierownik potwierdzi adres e-mail i sam ustawi hasło.','Zamknij','Link dla kierownika','Tworzenie linku…'],
 en:['Add a branch with its own sign-in and timesheet. The company keeps its existing NIP.','The manager will verify their email and choose their own password.','Close','Manager invitation link','Creating link…'],
 uk:['Додайте філію з окремим входом і табелем. NIP компанії залишиться незмінним.','Керівник підтвердить пошту та сам встановить пароль.','Закрити','Посилання для керівника','Створюємо посилання…'],
} as const;
function useLanguage(){
 const {i18n}=useTranslation();const language=i18n.resolvedLanguage?.split('-')[0];
 return language==='ru'||language==='pl'||language==='uk'?language:'en';
}
function useWords(){
 return copy[useLanguage()];
}
type LocationRow={organizationId?:string;id?:string;label:string;city:string;postalCode:string;streetAddress:string;archivedAt?:string};
type Result={mode?:'owner'|'branch';location?:(LocationRow & {directoryVisible?:boolean;workerApplicationsEnabled?:boolean})|null;locations?:LocationRow[];invitations?:LocationRow[];link?:string;state?:string;error?:string;organizationId?:string;label?:string;passwordRequired?:boolean};
const path='/api/timeax/company/locations';
const branchId=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const matchToken=/^#invite=([a-f0-9]{64})$/;
async function lookup(action:string,input:Record<string,unknown>,signal?:AbortSignal):Promise<Result>{
 const response=await fetch(path,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal,
  headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({action,input})});
 if(response.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error('unavailable');
 const value=await response.json() as Result;
 if(!response.ok)throw Error(value.error??'unavailable');
 return value;
}
const fields=['label','city','postalCode','streetAddress','email'] as const;
export async function locationDirectory(kind:'agency'|'factory',nip:string){
 const r=await lookup('worker-directory',{kind,nip}) as Result&{matches?:unknown};
 if(!Array.isArray(r.matches)||r.matches.length>50)throw Error('unavailable');
 return r.matches.map((x:Record<string,unknown>)=>{
  if(!x||typeof x.id!=='string'||!branchId.test(x.id)||typeof x.worksiteId!=='string'||!branchId.test(x.worksiteId)||
   typeof x.name!=='string'||typeof x.address!=='string')throw Error('unavailable');
  return {id:x.id,worksiteId:x.worksiteId,name:x.name,address:x.address};
 });
}
export async function sendLocationApplication(input:{organizationId:string;worksiteId:string;nip:string;firstName:string;lastName:string}){
 const r=await lookup('worker-apply',input) as Result&{id?:string};
 if(typeof r.id!=='string'||!branchId.test(r.id)||!['pending','approved'].includes(r.state??''))throw Error('unavailable');
 return {id:r.id,state:r.state};
}
export async function boundLocationApplications(organizationId:string,signal:AbortSignal){
 const r=await lookup('worker-bound-sites',{organizationId},signal) as Result&{applications?:unknown};
 if(!Array.isArray(r.applications)||r.applications.length>50)throw Error('unavailable');
 return new Map(r.applications.map((x:Record<string,unknown>)=>{
  if(!x||typeof x.id!=='string'||!branchId.test(x.id)||typeof x.worksiteId!=='string'||!branchId.test(x.worksiteId)||
   typeof x.address!=='string')throw Error('unavailable');
  return [x.id,{id:x.worksiteId,address:x.address}];
 }));
}
const explain=(words:ReturnType<typeof useWords>,error:unknown)=>words[error instanceof Error&&error.message==='location-unavailable'?19:error instanceof Error&&error.message==='location-address-already-registered'?21:20];

function exactAddress(x:LocationRow|null|undefined){
 if(!x||typeof x.streetAddress!=='string'||typeof x.city!=='string'||!/^\d{2}-\d{3}$/.test(x.postalCode))return '';
 return x.streetAddress+', '+x.postalCode+' '+x.city;
}
export function BranchLocationAddress({organizationId}:{organizationId:string}){
 const [value,setValue]=useState<{organizationId:string;address:string}>();
 useEffect(()=>{
  const ctrl=new AbortController();
  void lookup('list',{organizationId},ctrl.signal).then(result=>{
   if(!ctrl.signal.aborted)setValue({organizationId,address:result.mode==='branch'?exactAddress(result.location):''});
  }).catch(()=>{});
  return()=>ctrl.abort();
 },[organizationId]);
 return value?.organizationId===organizationId&&value.address?<small className="muted-copy">{value.address}</small>:null;
}
export function CompanyLocations({organizationId,siteSelection=false,home=false}:{organizationId:string;siteSelection?:boolean;home?:boolean}){
 const language=useLanguage(),w=copy[language],ui=locationUi[language],id=useId(),[data,setData]=useState<Result>(),[busy,setBusy]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null),firstField=useRef<HTMLInputElement>(null),resultField=useRef<HTMLInputElement>(null);
 const [formError,setFormError]=useState('');
 const [link,setLink]=useState(''),[error,setError]=useState(''),[copied,setCopied]=useState(false);
 useEffect(()=>{if(link&&!busy)resultField.current?.focus();},[link,busy]);
 useEffect(()=>{
  const ctrl=new AbortController();
  void lookup('list',{organizationId},ctrl.signal).then(setData).catch(()=>{});
  return()=>ctrl.abort();
 },[organizationId]);
 if(!data)return null;
 if(data.mode==='branch'&&home)return exactAddress(data.location)?<p className="location-current-address muted-copy"><MapPin size={16} aria-hidden="true"/>{exactAddress(data.location)}</p>:null;
 if(data.mode==='branch')return data.location?<><section className="dashboard-panel"><h2>{w[0]}</h2><p>{exactAddress(data.location)}</p></section>
  {siteSelection&&<BranchVisibility organizationId={organizationId} initial={data.location}/>}</>:null;
 async function create(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy)return;
  const form=new FormData(event.currentTarget);setBusy(true);setFormError('');setError('');setLink('');setCopied(false);
  try{
   const r=await lookup('invite',Object.fromEntries([['organizationId',organizationId],...fields.map(f=>[f,String(form.get(f)??'')])]));
   if(!r.link||!/^\/location-invite#invite=[a-f0-9]{64}$/.test(r.link))throw Error('unavailable');
   setLink(new URL(r.link,location.origin).href);dialog.current?.close();
   try{setData(await lookup('list',{organizationId}));}catch(e){setError(explain(w,e));}
  }catch(e){setFormError(explain(w,e));}
  finally{setBusy(false)}
 }
 async function revoke(id:string){
  if(busy||!branchId.test(id))return;setBusy(true);setError('');
  try{
   await lookup('revoke',{organizationId,id});setLink('');setCopied(false);
   setData(await lookup('list',{organizationId}));
  }catch(e){setError(explain(w,e));}
  finally{setBusy(false)}
 }
 if(data.mode!=='owner')return null;
 return <section className="dashboard-panel company-locations" aria-labelledby={id+'-title'}>
  <div className="company-locations__header">
   <div className="company-locations__icon"><MapPin aria-hidden="true" size={22}/></div>
   <div className="company-locations__intro"><h2 id={id+'-title'}>{w[0]}</h2><p>{ui[0]}</p></div>
   <button type="button" className="button button--primary" aria-haspopup="dialog" aria-controls={id+'-dialog'}
    disabled={busy} onClick={()=>{const popup=dialog.current;if(popup&&!popup.open){setFormError('');popup.showModal();firstField.current?.focus();}}}><Plus size={18} aria-hidden="true"/>{w[1]}</button>
  </div>
  <dialog id={id+'-dialog'} ref={dialog} className="company-locations__dialog" aria-labelledby={id+'-dialog-title'}
   onCancel={e=>{if(busy)e.preventDefault();}} onClose={e=>{e.currentTarget.querySelector('form')?.reset();}}>
   <div className="company-locations__header">
    <div className="company-locations__icon"><MapPin aria-hidden="true" size={22}/></div>
    <div className="company-locations__intro"><h2 id={id+'-dialog-title'}>{w[1]}</h2><p>{ui[0]}</p></div>
   </div>
   <form className="company-locations__form" onSubmit={create} aria-busy={busy}>
   <fieldset disabled={busy} className="company-locations__fields">
    {fields.map((f,i)=><label className="company-locations__field" data-field={f} key={f}><span>{w[i+2]}</span>
     <input name={f} type={f==='email'?'email':'text'} maxLength={[120,100,6,180,254][i]}
      pattern={f==='postalCode'?'[0-9]{2}-[0-9]{3}':undefined} title={f==='postalCode'?'00-000':undefined}
      placeholder={f==='postalCode'?'00-000':undefined} autoComplete={['off','address-level2','postal-code','street-address','off'][i]}
      aria-describedby={f==='email'?id+'-manager':undefined}
      ref={i===0?firstField:undefined} required/>
     {f==='email'&&<small id={id+'-manager'}>{ui[1]}</small>}
    </label>)}
   </fieldset>
   {formError&&<p role="alert">{formError}</p>}
   <div className="company-locations__actions">
    <button type="button" className="button button--outline" disabled={busy} onClick={()=>dialog.current?.close()}>{ui[2]}</button>
    <button type="submit" className="button button--primary" disabled={busy}>{busy?ui[4]:w[7]}</button>
   </div>
   </form>
  </dialog>
  {link&&<div className="company-locations__result" aria-live="polite">
   <label className="company-locations__field"><span>{ui[3]}</span><input ref={resultField} value={link} readOnly onFocus={e=>e.currentTarget.select()}/></label>
   <button type="button" className="button button--outline" onClick={()=>void navigator.clipboard.writeText(link).then(()=>setCopied(true)).catch(()=>setError(w[20]))}>{copied?w[9]:w[8]}</button>
  </div>}
  {error&&<p role="alert">{error}</p>}
  {!home&&!!data.locations?.length&&<ul className="company-locations__list">{data.locations.map(row=><li key={row.organizationId}><span><strong>{row.label}</strong><br/>{exactAddress(row)}</span></li>)}</ul>}
  {!home&&!!data.invitations?.length&&<><h3>{w[10]}</h3><ul className="company-locations__list">{data.invitations.map(row=><li key={row.id}><span><strong>{row.label}</strong><br/>{exactAddress(row)}</span>
   <button type="button" className="button button--outline" disabled={busy} onClick={()=>row.id&&void revoke(row.id)}>{w[11]}</button></li>)}</ul></>}
 </section>
}

function BranchVisibility({organizationId,initial}:{organizationId:string;initial:NonNullable<Result['location']>}){
 const w=useWords(),v=visibilityCopy[useLanguage()];
 const [visible,setVisible]=useState(initial.directoryVisible===true),[applications,setApplications]=useState(initial.workerApplicationsEnabled===true);
 const [busy,setBusy]=useState(false),[saved,setSaved]=useState(false),[error,setError]=useState('');
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy)return;setBusy(true);setError('');setSaved(false);
  try{
   await lookup('visibility',{organizationId,directoryVisible:visible,workerApplicationsEnabled:visible&&applications});setSaved(true);
  }catch(err){setError(explain(w,err));}
  finally{setBusy(false)}
 }
 return <section className="dashboard-panel"><h2>{w[0]}</h2><form onSubmit={save}>
  <p><label><input type="checkbox" checked={visible} disabled={busy} onChange={e=>{setVisible(e.target.checked);if(!e.target.checked)setApplications(false);setSaved(false)}}/> {v[0]}</label></p>
  <p><label><input type="checkbox" checked={applications} disabled={!visible||busy} onChange={e=>{setApplications(e.target.checked);setSaved(false)}}/> {v[1]}</label></p>
  <button className="button button--primary" disabled={busy}>{v[2]}</button>
  {saved&&<p role="status">{v[3]}</p>}{error&&<p role="alert">{error}</p>}
 </form></section>;
}

export function LocationInvitePage(){
 const w=useWords(),navigate=useNavigate(),secret=useRef(matchToken.exec(location.hash)?.[1]);
 const client=useMemo(()=>createWorkingRegistrationClient(location.origin,fetch.bind(window)),[]);
 const [stage,setStage]=useState<'check'|'email'|'code'|'details'|'invalid'>('check'),[error,setError]=useState('');
 const [email,setEmail]=useState(''),[code,setCode]=useState(''),[password,setPassword]=useState(''),[terms,setTerms]=useState(false);
 const [label,setLabel]=useState(''),[needsPassword,setNeedsPassword]=useState(false),[busy,setBusy]=useState(false);
 const [otpLength,setOtpLength]=useState<6|8>(6);
 async function verified(signal?:AbortSignal){
  if(!secret.current)return setStage('invalid');
  const r=await lookup('preview',{token:secret.current},signal);
  if(r.state==='ready'&&r.organizationId&&branchId.test(r.organizationId)){navigate('/workspace/'+r.organizationId,{replace:true});return;}
  if(r.state!=='details-required'||typeof r.label!=='string')throw Error('unavailable');
  setLabel(r.label);setNeedsPassword(r.passwordRequired===true);setStage('details');
 }
 useEffect(()=>{
  if(!secret.current){setStage('invalid');return;}
  // Keep the invite only in this page instance, not history, analytics or storage.
  history.replaceState(history.state,'',location.pathname);
  const c=new AbortController();
  void client.context(c.signal).then(async s=>{
   if(c.signal.aborted)return;
   setOtpLength(s?.otpLength??6);
   if(s?.state==='verified')await verified(c.signal);else setStage('email');
  }).catch(()=>{if(!c.signal.aborted)setStage('invalid');});
  return()=>c.abort();
 // One invitation per mounted page.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[client]);
 async function next(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy||!secret.current)return;setBusy(true);setError('');
  const signal=new AbortController().signal;
  try{
   if(stage==='email'){
    if(await client.sendCode(email.trim(),signal)!=='accepted')throw Error('unavailable');
    const ctx=await client.context(signal);setOtpLength(ctx?.otpLength??6);setStage('code');
   }else if(stage==='code'){
    if(await client.verifyCode(email.trim(),normalizeEmailCode(code),signal)!=='verified')throw Error('unavailable');
    await verified(signal);
   }else if(stage==='details'&&terms){
    const r=await lookup('claim',{token:secret.current,termsVersion,...(needsPassword?{password}:{})});
    if(r.state!=='ready'||!r.organizationId||!branchId.test(r.organizationId))throw Error('unavailable');
    secret.current=undefined;navigate('/workspace/'+r.organizationId,{replace:true});
   }
  }catch(err){setError(explain(w,err));}
  finally{setBusy(false)}
 }
 return <main className="dashboard-panel"><h1>{w[12]}</h1>
  {stage==='invalid'?<><p role="alert">{w[19]}</p><SupportLink/></>:stage==='check'?<p role="status">…</p>:<form onSubmit={next}>
   {stage==='email'&&<label className="form-field">{w[6]}<input autoComplete="email" type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>}
   {stage==='code'&&<label className="form-field">{w[14]}<input autoComplete="one-time-code" inputMode="numeric" pattern={'[0-9]{'+otpLength+'}'} maxLength={otpLength+8} required value={code} onChange={e=>setCode(normalizeEmailCode(e.target.value))}/></label>}
   {stage==='details'&&<><p>{label}</p>{needsPassword&&<label className="form-field">{w[16]}<input type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} required minLength={12} maxLength={128}/></label>}
    <label><input type="checkbox" checked={terms} onChange={e=>setTerms(e.target.checked)} required/> <Link to={'/terms/'+termsVersion} target="_blank" rel="noopener noreferrer">{w[17]}</Link></label></>}
   {error&&<><p role="alert">{error}</p><SupportLink/></>}
   <button className="button button--primary" disabled={busy||stage==='details'&&!terms}>{w[stage==='email'?13:stage==='code'?15:18]}</button>
  </form>}
  <AuthAssistant/>
 </main>;
}

