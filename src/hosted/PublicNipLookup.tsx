import {Search,X} from 'lucide-react';
import {useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {sendLocationApplication} from './CompanyLocations';
import {ApplicationNameFields} from './ApplicationNameFields';

const words={
 pl:['Znajdź firmę','Wpisz NIP firmy, aby zobaczyć dostępne adresy.','Szukaj','Wpisz poprawny NIP.','Nie znaleziono publicznie dostępnych lokalizacji.','Nie udało się teraz wyszukać. Spróbuj ponownie.','Zgłoś się jako pracownik','Agencja','Zakład pracy','Wybrana lokalizacja','Wyślij wniosek','Wniosek wysłany do wybranej lokalizacji. Dostęp uzyskasz po akceptacji.','Powrót do zwykłej rejestracji','Szukamy…','Wczytywanie…','Wyświetlamy pierwsze 50 lokalizacji.','Tylko wybrana lokalizacja zobaczy Twój wniosek.'],
 ru:['Найти компанию','Введи NIP компании, чтобы увидеть доступные адреса.','Найти','Проверь, правильно ли введён NIP.','Нет локаций, открытых для публичного поиска.','Поиск сейчас недоступен. Попробуй ещё раз.','Подключиться как работник','Агентство','Производство','Выбранная локация','Отправить заявку','Заявка отправлена в выбранную локацию. Доступ откроется после одобрения.','Перейти к обычной регистрации','Ищем…','Загрузка…','Показываем первые 50 локаций.','Заявку увидит только выбранная локация.'],
 uk:['Знайти компанію','Введи NIP компанії, щоб побачити доступні адреси.','Знайти','Перевір, чи правильно введено NIP.','Немає локацій, відкритих для публічного пошуку.','Пошук зараз недоступний. Спробуй ще раз.','Приєднатися як працівник','Агентство','Підприємство','Вибрана локація','Надіслати заявку','Заявку надіслано до вибраної локації. Доступ відкриється після схвалення.','Перейти до звичайної реєстрації','Шукаємо…','Завантаження…','Показуємо перші 50 локацій.','Заявку побачить лише вибрана локація.'],
 en:['Find a company','Enter the company NIP to see available addresses.','Find','Enter a valid NIP.','No locations are available in public search.','Search is temporarily unavailable. Try again.','Apply as a worker','Agency','Production site','Selected location','Send application','Sent to the selected location. Your access starts after approval.','Go to regular registration','Searching…','Loading…','Showing the first 50 locations.','Only the selected location sees your application.'],
} as const;
function useWords(){const {i18n}=useTranslation();const l=i18n.resolvedLanguage?.split('-')[0] as keyof typeof words;return words[l]??words.en}
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
export function publicNip(value:string){const s=value.replace(/[\s-]/g,'');return /^[0-9]{10}$/.test(s)&&! /^(\d)\1{9}$/.test(s)&&[6,5,7,2,3,4,5,6,7].reduce((sum,w,i)=>sum+w*Number(s[i]),0)%11===Number(s[9])?s:''}
export type PublicNipTarget={nip:string;organizationId:string;worksiteId:string};
type Site=Omit<PublicNipTarget,'nip'>&{name:string;address:string;acceptsWorkerApplications:boolean;kind:'agency'|'factory'};
const route='/api/timeax/public/nip';
export function readPublicNipTarget(hash:string):PublicNipTarget|undefined{
 const p=new URLSearchParams(hash.replace(/^#/,''));
 const nip=p.get('nip'),organizationId=p.get('company'),worksiteId=p.get('site');
 return p.size===3&&nip&&publicNip(nip)===nip&&uuid(organizationId)&&uuid(worksiteId)?{nip,organizationId,worksiteId}:undefined;
}
async function searchNip(nip:string,signal?:AbortSignal){
 const r=await fetch(route,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({nip})});
 if(!r.ok||r.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error('unavailable');
 const o=await r.json() as {matches?:Site[];limited?:boolean};
 if(!Array.isArray(o.matches)||o.matches.length>50||o.matches.some(x=>!uuid(x?.organizationId)||!uuid(x?.worksiteId)||typeof x.name!=='string'||typeof x.address!=='string'||!['agency','factory'].includes(x.kind)||typeof x.acceptsWorkerApplications!=='boolean'))throw Error('unavailable');
 return {matches:o.matches,limited:o.limited===true};
}
export function PublicNipLookup(){
 const c=useWords(),{t}=useTranslation(),{pathname}=useLocation(),label=useId(),help=useId(),popup=useId();
 const [active,A]=useState(false),[shown,H]=useState(false),[raw,N]=useState(''),[busy,B]=useState(false),[err,E]=useState<number>();
 const [result,R]=useState<{nip:string;rows:Site[];limited:boolean}>();
 const ctrl=useRef<AbortController|undefined>(undefined),dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null),input=useRef<HTMLInputElement>(null);
 useEffect(()=>{const a=new AbortController();void fetch(route,{credentials:'omit',cache:'no-store',redirect:'error',signal:a.signal}).then(r=>r.ok?r.json():null).then(v=>{if(!a.signal.aborted)A(v?.enabled===true)}).catch(()=>{});return()=>{a.abort();ctrl.current?.abort()}},[]);
 useEffect(()=>{
  if(pathname!=='/')close(false);
 },[pathname]);
 function open(){
  const view=dialog.current;if(!view||view.open)return;
  view.showModal();H(true);input.current?.focus();
 }
 function close(restore=true){
  const view=dialog.current;if(!view?.open)return;
  ctrl.current?.abort();ctrl.current=undefined;B(false);view.close();H(false);
  if(restore)trigger.current?.focus({preventScroll:true});
 }
 async function submit(e:FormEvent){
  e.preventDefault();if(ctrl.current)return;R(undefined);E(undefined);
  const nip=publicNip(raw);if(!nip){E(3);return}
  const a=new AbortController();ctrl.current=a;B(true);
  try{const x=await searchNip(nip,a.signal);if(!a.signal.aborted)R({nip,rows:x.matches,limited:x.limited})}catch{if(!a.signal.aborted)E(5)}finally{if(ctrl.current===a){ctrl.current=undefined;B(false)}}
 }
 if(!active)return null;
 return <div className="public-company-search">
  <button type="button" className="button button--outline public-company-search-trigger" ref={trigger} aria-haspopup="dialog" aria-controls={popup} aria-expanded={shown} onClick={open}>
   <Search size={19} aria-hidden="true"/>{c[0]}
  </button>
  <dialog id={popup} className="public-company-search-dialog" ref={dialog} aria-labelledby={label} aria-describedby={help} onCancel={e=>{e.preventDefault();close()}}>
   <div className="public-company-search-heading"><h2 id={label}>{c[0]}</h2><button type="button" className="icon-button" onClick={()=>close()} aria-label={t('common.close')}><X size={21} aria-hidden="true"/></button></div>
   <p id={help}>{c[1]}</p>
   <form className="public-company-search-form" onSubmit={submit}><label className="field-label">NIP<input ref={input} required inputMode="numeric" autoComplete="off" maxLength={24} value={raw} disabled={busy} onChange={e=>{N(e.target.value);R(undefined);E(undefined)}}/></label><button className="button button--primary" disabled={busy}>{busy?c[13]:c[2]}</button></form>
   {err!==undefined&&<p role="alert">{c[err]}</p>}{result?.rows.length===0&&<p role="status">{c[4]}</p>}{result?.limited&&<p role="status">{c[15]}</p>}
   {result?.rows.length? <ul className="public-company-search-results">{result.rows.map(x=><li className="notice-box" key={x.worksiteId}><strong>{x.name}</strong><p>{x.address} · {c[x.kind==='agency'?7:8]}</p>{x.acceptsWorkerApplications&&<Link className="button button--outline" to={'/register/worker#'+new URLSearchParams({nip:result.nip,company:x.organizationId,site:x.worksiteId})} onClick={e=>{if(e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.shiftKey)close(false)}}>{c[6]}</Link>}</li>)}</ul>:null}
  </dialog>
 </div>;
}
export function PreselectedNipApplication({target,onSessionExpired}:{target:PublicNipTarget;onSessionExpired:()=>void}){
 const c=useWords(),[revision,J]=useState(0),[site,S]=useState<Site>(),[first,F]=useState(''),[last,L]=useState(''),[waiting,W]=useState(true),[error,E]=useState(false),[busy,B]=useState(false),[sent,P]=useState(false),lock=useRef(false);
 useEffect(()=>{const a=new AbortController();void searchNip(target.nip,a.signal).then(result=>{
  if(a.signal.aborted)return;const s=result.matches.find(x=>x.organizationId===target.organizationId&&x.worksiteId===target.worksiteId&&x.acceptsWorkerApplications);S(s);E(!s);
 }).catch(()=>{if(!a.signal.aborted)E(true)}).finally(()=>{if(!a.signal.aborted)W(false)});return()=>a.abort()},[target.nip,target.organizationId,target.worksiteId,revision]);
 async function send(e:FormEvent){
  e.preventDefault();if(lock.current||!site||sent||!first.trim()||!last.trim())return;lock.current=true;B(true);E(false);
  try{
   // Public visibility can be withdrawn while the worker is verifying their e-mail
   // or filling the form. Recheck the exact selected address, never silently fall back.
   const current=await searchNip(target.nip);
   if(!current.matches.some(x=>x.organizationId===target.organizationId&&x.worksiteId===target.worksiteId&&x.acceptsWorkerApplications)){S(undefined);throw Error('unavailable')}
   const r=await sendLocationApplication({...target,firstName:first.trim(),lastName:last.trim()});if(r.state!=='pending')throw Error('unavailable');P(true);
  }
  catch(e){if(e instanceof Error&&['login','valid-session-required'].includes(e.message))onSessionExpired();else E(true)}finally{lock.current=false;B(false)}
 }
 return <section aria-busy={waiting||busy}><h2>{c[9]}</h2>{waiting&&<p role="status">{c[14]}</p>}
  {site&&<article className="notice-box"><strong>{site.name}</strong><p>{site.address}</p>
   {sent?<p role="status">{c[11]}</p>:<form className="auth-form" onSubmit={send}><p>{c[16]}</p><ApplicationNameFields first={first} last={last} onFirst={F} onLast={L} disabled={busy}/><button className="button button--primary" disabled={busy||!first.trim()||!last.trim()}>{c[10]}</button></form>}
  </article>}{error&&<p role="alert">{c[5]} {!site&&<button type="button" className="button button--outline" onClick={()=>{W(true);E(false);J(n=>n+1)}}>{c[2]}</button>}</p>}
  <Link to={site?.kind==='factory'?'/register/worker?target=factory':'/register/worker'}>{c[12]}</Link>
 </section>;
}
