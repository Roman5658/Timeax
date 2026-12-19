import {useEffect,useState} from 'react';
import {isPolishNip} from '../modules/subscriptions/domain/billing-profile.mjs';

const translations={
 ru:{title:'Реквизиты продавца',fields:['Компания-продавец','NIP','Юридический адрес','Почта по фактурам','Платёжный оператор','Кто выставляет фактуры'],instruction:'Как перейти на реальные платежи',steps:['Подтверди с инкубатором продавца, способ выставления фактур и аккаунт получателя платежей.','Добавь ключи согласованного оператора в защищённые настройки сервера, не на эту страницу и не в код. Подключение оператора должно быть готово отдельно.','Проверь оплату, автопродление, отмену и фактуру в песочнице.','В Render открой сервис Timeax → Manual Deploy → Deploy latest commit. Проверь, что релиз Live. Один деплой не включает оплату и не переносит действующие подписки.'],pick:'Выбрать оператора'},
 pl:{title:'Dane sprzedawcy',fields:['Nazwa sprzedawcy','NIP','Adres siedziby','E-mail do spraw faktur','Operator płatności','Wystawca faktur'],instruction:'Jak przejść na płatności rzeczywiste',steps:['Potwierdź z inkubatorem sprzedawcę, sposób wystawiania faktur i konto odbiorcy płatności.','Wprowadź klucze operatora w chronionej konfiguracji serwera, nie na tej stronie i nie w kodzie. Integrację operatora trzeba przygotować osobno.','W środowisku testowym sprawdź płatność, odnowienie, rezygnację i fakturę.','W Render otwórz Timeax → Manual Deploy → Deploy latest commit. Sprawdź status Live. Samo wdrożenie nie uruchamia płatności i nie przenosi abonamentów.'],pick:'Wybierz operatora'},
 uk:{title:'Реквізити продавця',fields:['Назва продавця','NIP','Юридична адреса','Електронна пошта для рахунків','Платіжний оператор','Хто виставляє рахунки'],instruction:'Як перейти на реальні платежі',steps:['Підтвердьте з інкубатором продавця, виставлення рахунків та рахунок отримувача платежів.','Додайте ключі в захищені параметри сервера, не на цій сторінці й не в коді. Спочатку підключіть оператора.','У тестовому середовищі перевірте оплату, поновлення, скасування і рахунок.','У Render відкрийте Timeax → Manual Deploy → Deploy latest commit. Перевірте статус Live. Розгортання не вмикає платежі й не переносить підписки.'],pick:'Обрати оператора'},
 en:{title:'Seller details',fields:['Seller name','NIP','Registered address','Invoice contact email','Payment provider','Invoice issuer'],instruction:'How to switch to live payments',steps:['Confirm the seller, invoice process and payment recipient with the incubator.','Put provider keys in protected server settings, not this page or the code. Integrate the provider separately first.','Test payment, renewal, cancellation and invoices in the sandbox.','In Render open Timeax → Manual Deploy → Deploy latest commit. Verify the release is Live. Deploying does not turn on payments or migrate subscriptions.'],pick:'Choose a provider'},
};
export function ownerSellerCopy(lang:string){return translations[lang as keyof typeof translations]??translations.en;}
const fields=['legalName','nip','registeredAddress','invoiceEmail','provider','invoiceIssuer'] as const;
type Seller=Record<typeof fields[number],string>;
const blank:Seller={legalName:'',nip:'',registeredAddress:'',invoiceEmail:'',provider:'',invoiceIssuer:''};
const providers=['PayPal Business','Przelewy24','Other'];
const stateCopy={
 ru:{save:'Сохранить продавца',saved:'Реквизиты сохранены',error:'Не удалось сохранить реквизиты',changed:'Реквизиты уже изменены. Обнови их и попробуй снова.',loading:'Загружаем реквизиты…',unavailable:'Не удалось загрузить реквизиты.',refresh:'Обновить',note:'Сохранение меняет реквизиты продавца, но не платёжный аккаунт.'},
 pl:{save:'Zapisz sprzedawcę',saved:'Dane zapisane',error:'Nie udało się zapisać danych.',changed:'Dane zmieniono. Odśwież i spróbuj ponownie.',loading:'Wczytuję dane…',unavailable:'Nie udało się wczytać danych.',refresh:'Odśwież',note:'Zapis zmienia dane sprzedawcy, ale nie konto płatnicze.'},
 uk:{save:'Зберегти продавця',saved:'Реквізити збережено',error:'Не вдалося зберегти реквізити.',changed:'Реквізити вже змінено. Онови їх і спробуй ще раз.',loading:'Завантажуємо реквізити…',unavailable:'Не вдалося завантажити реквізити.',refresh:'Оновити',note:'Збереження змінює реквізити продавця, але не платіжний акаунт.'},
 en:{save:'Save seller',saved:'Seller details saved',error:'Could not save seller details.',changed:'Details have changed. Refresh and try again.',loading:'Loading seller details…',unavailable:'Could not load seller details.',refresh:'Refresh',note:'Saving changes seller details, not the payment account.'},
};
type Reply={profile:Seller|null;revision:number};
const routeCopy={
 ru:{title:'Получатель в тестовом PayPal',active:'Сейчас',inactive:'Получатель не выбран',choose:'Выбрать получателя',review:'Подтвердить смену',apply:'Переключить новые платежи',cancel:'Отмена',scope:'Уже созданные заказы и подписки не меняются.',saved:'Получатель новых платежей изменён.',reload:'Обновить',error:'Не удалось переключить. Обнови список.'},
 pl:{title:'Odbiorca w testowym PayPal',active:'Obecnie',inactive:'Brak aktywnego odbiorcy',choose:'Wybierz odbiorcę',review:'Potwierdź zmianę',apply:'Przełącz nowe płatności',cancel:'Anuluj',scope:'Złożone zamówienia i aktywne abonamenty nie zmienią się.',saved:'Odbiorca nowych płatności został zmieniony.',reload:'Odśwież',error:'Zmiana nie powiodła się. Odśwież listę.'},
 uk:{title:'Одержувач у тестовому PayPal',active:'Зараз',inactive:'Одержувача не вибрано',choose:'Обрати одержувача',review:'Підтвердити зміну',apply:'Перемкнути нові платежі',cancel:'Скасувати',scope:'Створені замовлення та чинні підписки не зміняться.',saved:'Одержувача нових платежів змінено.',reload:'Оновити',error:'Не вдалося перемкнути. Онови список.'},
 en:{title:'Sandbox PayPal recipient',active:'Current',inactive:'No active recipient',choose:'Choose recipient',review:'Review change',apply:'Switch new payments',cancel:'Cancel',scope:'Existing orders and subscriptions will not change.',saved:'The recipient for new payments has changed.',reload:'Refresh',error:'Could not switch. Refresh the list.'}
} as const;
type SellerRouting={active:number;generation:number;options:{revision:number;name:string;accountSuffix:string}[]};

function OwnerSellerRouting({lang,run}:{lang:string;run:<T>(body:object,signal?:AbortSignal)=>Promise<T>}){
 const c=routeCopy[lang as keyof typeof routeCopy]??routeCopy.en;
 const [view,setView]=useState<SellerRouting|null>(null),[selection,select]=useState<number|null>(null);
 const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[revision,refresh]=useState(0);
 useEffect(()=>{
  const ac=new AbortController();
  void run<SellerRouting>({action:'seller-routing-read'},ac.signal).then(result=>{
   if(!ac.signal.aborted){setView(result);select(null);setConfirm(false);}
  }).catch(()=>{if(!ac.signal.aborted){setView(null);setConfirm(false);}});
  return()=>ac.abort();
 },[run,revision]);
 if(!view||!Array.isArray(view.options)||!view.options.length)return null;
 const active=view.options.find(o=>o.revision===view.active),next=view.options.find(o=>o.revision===selection);
 const label=(o:NonNullable<typeof next>)=>o.name+' · PayPal •••• '+o.accountSuffix;
 async function apply(){
  if(!view||!next||!confirm||busy||next.revision===view.active)return;
  setBusy(true);setNotice('');
  try{
   const updated=await run<SellerRouting>({action:'seller-routing-activate',expected:view.generation,revision:next.revision});
   if(updated.active!==next.revision)throw Error();
   setView(updated);select(null);setConfirm(false);setNotice(c.saved);
  }catch{setConfirm(false);setNotice(c.error);}
  finally{setBusy(false);}
 }
 return <section className="owner-panel__card" aria-label={c.title}>
  <h3>{c.title}</h3>
  <p>{c.active}: <strong>{active?label(active):view.active?c.error:c.inactive}</strong></p>
  <div className="auth-form">
   <label className="field-label">{c.choose}<select value={selection??''} disabled={busy||confirm} onChange={e=>{select(Number(e.target.value)||null);setNotice('');}}>
    <option value="">{c.choose}</option>{view.options.filter(o=>o.revision!==view.active).map(o=><option key={o.revision} value={o.revision}>{label(o)}</option>)}
   </select></label>
   {confirm&&next?<><p><strong>{label(next)}</strong></p><p>{c.scope}</p>
    <div className="form-actions"><button type="button" className="button button--primary" disabled={busy} onClick={()=>void apply()}>{c.apply}</button>
     <button type="button" className="button button--outline" disabled={busy} onClick={()=>setConfirm(false)}>{c.cancel}</button></div></>:
    <div className="form-actions"><button type="button" className="button button--primary" disabled={!next||busy} onClick={()=>setConfirm(true)}>{c.review}</button>
     <button type="button" className="button button--outline" disabled={busy} onClick={()=>{setNotice('');refresh(n=>n+1);}}>{c.reload}</button></div>}
  </div>
  {notice&&<p role="status">{notice}</p>}
 </section>;
}
export function OwnerSellerSettings({lang,run}:{lang:string;run:<T>(body:object,signal?:AbortSignal)=>Promise<T>}){
 const c=ownerSellerCopy(lang),d=stateCopy[lang as keyof typeof stateCopy]??stateCopy.en;
 const [seller,setSeller]=useState({...blank}),[notice,setNotice]=useState(''),[revision,setRevision]=useState<number|null>(null);
 const [busy,setBusy]=useState(false),[unavailable,setUnavailable]=useState(false),[reload,reloadSeller]=useState(0);
 useEffect(()=>{
  const ac=new AbortController();setRevision(null);setUnavailable(false);setNotice('');
  void run<Reply>({action:'seller-profile-read'},ac.signal).then(result=>{
   if(ac.signal.aborted)return;
   setSeller(result.profile??{...blank});setRevision(result.revision);
  }).catch(()=>{if(!ac.signal.aborted)setUnavailable(true)});
  return()=>ac.abort();
 },[run,reload]);
 if(revision===null)return <section className="owner-panel__card" aria-label={c.title}>
  <p role="status">{unavailable?d.unavailable:d.loading}</p>
  {unavailable&&<button type="button" className="button button--outline" onClick={()=>reloadSeller(i=>i+1)}>{d.refresh}</button>}
 </section>;
 const update=(k:typeof fields[number],v:string)=>{setNotice('');setSeller(s=>({...s,[k]:v}))};
 const save=async()=>{
  if(busy||revision===null)return;
  if(!isPolishNip(seller.nip)){setNotice(c.fields[1]+': '+d.error);return;}
  setBusy(true);setNotice('');
  try{
   const result=await run<Reply>({action:'seller-profile-save',revision,profile:seller});
   if(!result.profile||result.revision!==revision+1)throw Error();
   setSeller(result.profile);setRevision(result.revision);setNotice(d.saved);
  }catch(error){setNotice((error as Error).message==='changed'?d.changed:d.error)}
  finally{setBusy(false)}
 };
 return <section className="owner-panel__card" aria-label={c.title}>
  <form className="auth-form" onSubmit={e=>{e.preventDefault();void save()}}>
   {fields.map((k,i)=><label className="field-label" key={k}>{c.fields[i]}{k==='provider'?
    <select value={seller[k]} disabled={busy} required onChange={e=>update(k,e.target.value)}><option value="">{c.pick}</option>{providers.map(p=><option key={p}>{p}</option>)}</select>:
    <input type={k==='invoiceEmail'?'email':'text'} inputMode={k==='nip'?'numeric':undefined} autoComplete="off" maxLength={k==='nip'?10:240}
     value={seller[k]} disabled={busy} required onChange={e=>update(k,k==='nip'?e.target.value.replace(/\D/g,''):e.target.value)}/>}</label>)}
   <p>{d.note}</p>
   <div className="form-actions"><button type="submit" className="button button--primary" disabled={busy}>{d.save}</button>
    <button type="button" className="button button--outline" disabled={busy} onClick={()=>reloadSeller(i=>i+1)}>{d.refresh}</button></div>
  </form>
  {notice&&<p role="status">{notice}</p>}
  <OwnerSellerRouting lang={lang} run={run}/>
  <details><summary>{c.instruction}</summary><ol>{c.steps.map(s=><li key={s}>{s}</li>)}</ol></details>
 </section>;
}
