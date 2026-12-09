import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';

const copy={
 pl:{differentPassword:'Własne hasło musi się różnić od hasła startowego.',title:'Utwórz konto brygadzisty',email:'E-mail brygadzisty',initial:'Hasło startowe',hint:'Ustal hasło startowe (co najmniej 12 znaków) i przekaż je brygadziście osobiście. Hasło jest ważne 24 godziny i służy wyłącznie do jednorazowego uruchomienia dostępu.',prepared:'Dostęp przygotowany. Brygadzista potwierdzi e-mail i ustawi własne hasło przy pierwszym wejściu.',login:'Otwórz stronę logowania brygadzisty',first:'Pierwsze logowanie? Ustaw własne hasło',activation:'Wpisz jednorazowe hasło startowe otrzymane od produkcji.',activate:'Uruchom dostęp',renew:'Zaloguj się własnym hasłem, aby uruchomić dostęp.',invalid:'Nie udało się uruchomić dostępu. Sprawdź hasło startowe i jego ważność.',createError:'Nie udało się przygotować dostępu. Sprawdź lokalizację lub spróbuj ponownie.',duplicate:'Dostęp do tej lokalizacji dla tego adresu już przygotowano. Użyj ustalonego wcześniej hasła startowego.'},
 en:{differentPassword:'Your own password must be different from the initial password.',title:'Create team leader account',email:'Team leader email',initial:'Initial password',hint:'Choose an initial password (at least 12 characters) and give it to the team leader privately. It is valid for 24 hours and only used once to activate access.',prepared:'Access prepared. The team leader verifies their email and sets a private password on their first visit.',login:'Open team leader sign-in',first:'First time here? Set your password',activation:'Enter the one-time initial password from the factory.',activate:'Activate access',renew:'Sign in with your own password to activate access.',invalid:'Could not activate access. Check the initial password and that it is still valid.',createError:'Could not prepare access. Check the worksite or try again.',duplicate:'Access to this worksite has already been prepared for this address. Use the original initial password.'},
 ru:{differentPassword:'Свой пароль должен отличаться от стартового.',title:'Создать аккаунт бригадира',email:'Почта бригадира',initial:'Стартовый пароль',hint:'Задайте стартовый пароль (минимум 12 символов) и передайте его бригадиру лично. Пароль действует 24 часа и нужен один раз, чтобы активировать доступ.',prepared:'Доступ подготовлен. При первом входе бригадир подтвердит почту и задаст свой пароль.',login:'Открыть страницу входа бригадира',first:'Первый вход? Создать свой пароль',activation:'Введите одноразовый стартовый пароль от производства.',activate:'Активировать доступ',renew:'Войдите со своим паролем, чтобы активировать доступ.',invalid:'Не удалось активировать доступ. Проверьте стартовый пароль и срок его действия.',createError:'Не удалось подготовить доступ. Проверьте площадку или попробуйте ещё раз.',duplicate:'Доступ к этой площадке для указанной почты уже подготовлен. Используйте ранее заданный стартовый пароль.'},
 uk:{differentPassword:'Власний пароль має відрізнятися від стартового.',title:'Створити акаунт бригадира',email:'Пошта бригадира',initial:'Стартовий пароль',hint:'Задайте стартовий пароль (щонайменше 12 символів) і передайте його бригадиру особисто. Пароль діє 24 години й потрібен лише один раз, щоб активувати доступ.',prepared:'Доступ підготовлено. Під час першого входу бригадир підтвердить пошту й задасть свій пароль.',login:'Відкрити сторінку входу бригадира',first:'Перший вхід? Створити власний пароль',activation:'Введіть одноразовий стартовий пароль від виробництва.',activate:'Активувати доступ',renew:'Увійдіть зі своїм паролем, щоб активувати доступ.',invalid:'Не вдалося активувати доступ. Перевірте стартовий пароль і термін його дії.',createError:'Не вдалося підготувати доступ. Перевірте майданчик або спробуйте ще раз.',duplicate:'Доступ до цього майданчика для вказаної пошти вже підготовлено. Використайте раніше заданий стартовий пароль.'}
};
export function useLeaderAccessCopy(){const {i18n}=useTranslation();return copy[(i18n.resolvedLanguage??i18n.language).split('-')[0] as keyof typeof copy]??copy.pl;}
export type LeaderAccessStatus={enabled:true;pending:boolean;freshPassword:boolean};
export const initialPasswordOK=(p:string)=>[...p].length>=12&&new TextEncoder().encode(p).length<=72&&!/[\u0000-\u001f\u007f]/.test(p);
export async function leaderAccessCall(action:'status'|'prepare'|'activate',body?:unknown,signal?:AbortSignal):Promise<unknown>{
 const r=await fetch('/api/leader-access/'+action,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal,
  headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!r.ok||r.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error(r.status===409?'conflict':r.status===428?'fresh-password-required':'unavailable');
 return r.json();
}
export async function leaderAccessStatus(signal?:AbortSignal):Promise<LeaderAccessStatus|null>{
 try{const v=await leaderAccessCall('status',undefined,signal) as LeaderAccessStatus;
  return v?.enabled===true&&typeof v.pending==='boolean'&&typeof v.freshPassword==='boolean'?v:null;
 }catch{return null;}
}
export function LeaderAccessActivation({onActivate}:{onActivate:(result:unknown)=>Promise<void>}){
 const c=useLeaderAccessCopy(),[initial,setInitial]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
 return <form className="auth-form" onSubmit={async e=>{
  e.preventDefault();if(!initialPasswordOK(initial)||pending.current)return;
  const controller=new AbortController();pending.current=controller;setBusy(true);setError('');setInitial('');
  try{const out=await leaderAccessCall('activate',{initialPassword:initial},controller.signal);if(!controller.signal.aborted)await onActivate(out);}
  catch(e){if(!controller.signal.aborted)setError(e instanceof Error&&e.message==='fresh-password-required'?c.renew:c.invalid);}
  finally{if(!controller.signal.aborted)setBusy(false);if(pending.current===controller)pending.current=null;}
 }}>
  <p>{c.activation}</p>
  <label className="field-label">{c.initial}<input type="password" autoComplete="off" minLength={12} maxLength={72} required value={initial} onChange={e=>setInitial(e.target.value)} disabled={busy}/></label>
  {error&&<p role="alert">{error}</p>}
  <button className="button button--primary" disabled={busy||!initialPasswordOK(initial)}>{c.activate}</button>
 </form>;
}
export function LeaderAccessPrepared(){const c=useLeaderAccessCopy();return <p role="status">{c.prepared} <Link to="/leader/access">{c.login}</Link></p>;}