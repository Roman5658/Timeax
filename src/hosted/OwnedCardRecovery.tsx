import {useEffect,useRef,useState} from 'react';

const copy={
 ru:{open:'Сохранить действующие ключи этой карты',heading:'Действующие ключи NFC',signIn:'Выйди из Timeax и снова войди в этот кабинет по коду из письма, не по паролю. Вернись сюда в течение пяти минут.',scan:'В NFC Utils выбери «Читать карту». Приложи эту карту и вставь свежую ссылку сюда. Не открывай её.',url:'Ссылка со свежего чтения',retrieve:'Показать ключи один раз',key1:'Ключ 1 (метаданные)',key2:'Ключ 2 (подпись)',show:'Показать',hide:'Скрыть',copy:'Скопировать',copied:'Скопировано. Вставь в приватный менеджер паролей.',failed:'Ключи не выданы. Проверь вход и прочитай карту ещё раз.',warning:'Сохрани оба ключа в приватном менеджере паролей. Не пересылай, не делай скриншот и не меняй ключ 0. Через две минуты значения исчезнут.',close:'Закрыть'},
 pl:{open:'Zapisz obecne klucze tej karty',heading:'Obecne klucze NFC',signIn:'Wyloguj się i zaloguj kodem z wiadomości e-mail, nie hasłem. Wróć tutaj w ciągu pięciu minut.',scan:'Wybierz odczyt karty w NFC Utils. Zbliż kartę i wklej świeży adres bez otwierania go.',url:'Adres ze świeżego odczytu',retrieve:'Pokaż klucze jeden raz',key1:'Klucz 1 (metadane)',key2:'Klucz 2 (podpis)',show:'Pokaż',hide:'Ukryj',copy:'Kopiuj',copied:'Skopiowano. Wklej do prywatnego menedżera haseł.',failed:'Nie wydano kluczy. Sprawdź logowanie i odczytaj kartę ponownie.',warning:'Zapisz oba klucze w prywatnym menedżerze haseł. Nie wysyłaj ich, nie rób zrzutów i nie zmieniaj klucza 0. Wartości znikną za dwie minuty.',close:'Zamknij'},
 uk:{open:'Зберегти чинні ключі цієї картки',heading:'Чинні ключі NFC',signIn:'Вийди з Timeax і знову ввійди за кодом із листа, не за паролем. Повернися сюди протягом п’яти хвилин.',scan:'У NFC Utils вибери читання картки. Приклади картку і встав сюди свіжу адресу, не відкриваючи її.',url:'Посилання зі свіжого читання',retrieve:'Показати ключі один раз',key1:'Ключ 1 (метадані)',key2:'Ключ 2 (підпис)',show:'Показати',hide:'Приховати',copy:'Копіювати',copied:'Скопійовано. Встав у приватний менеджер паролів.',failed:'Ключі не видано. Перевір вхід і прочитай картку ще раз.',warning:'Збережи обидва ключі в приватному менеджері паролів. Не надсилай їх, не роби знімок екрана і не змінюй ключ 0. Через дві хвилини значення зникнуть.',close:'Закрити'},
 en:{open:'Save this card’s current keys',heading:'Current NFC keys',signIn:'Sign out, then sign in using the code from your email, not your password. Return here within five minutes.',scan:'In NFC Utils choose Read Tag. Tap this card and paste the fresh URL here without opening it.',url:'URL from the fresh reading',retrieve:'Show keys once',key1:'Key 1 (metadata)',key2:'Key 2 (signature)',show:'Show',hide:'Hide',copy:'Copy',copied:'Copied. Paste into your private password manager.',failed:'No keys released. Check your sign-in and read the card again.',warning:'Save both keys in your private password manager. Do not share or screenshot them, and do not change Key 0. Values disappear in two minutes.',close:'Close'},
};
const tap=/^#tap=([a-f0-9]{32}\.[a-f0-9]{32}\.[a-f0-9]{16})$/i;
const key=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x)&&!/^0+$/.test(x);
function parse(raw:string){
 try{
  const u=new URL(raw.trim());
  return u.origin===window.location.origin&&u.pathname==='/nfc/stationary-clock'&&!u.search&&!u.username&&!u.password?tap.exec(u.hash)?.[1]:undefined;
 }catch{return undefined;}
}

export function OwnedCardRecovery({fresh,cardId,url,language,disabled}:{
 fresh:boolean;cardId:string;url:string;language:string;disabled?:boolean;
}){
 const c=copy[language.split('-')[0] as keyof typeof copy]??copy.en;
 const [open,setOpen]=useState(false),[raw,setRaw]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [visible,setVisible]=useState<'metaKey'|'readKey'|null>(null);
 const [keys,setKeys]=useState<{metaKey:string;readKey:string}|null>(null);
 const used=useRef(false),controller=useRef<AbortController|null>(null);
 const clear=()=>{controller.current?.abort();setOpen(false);setRaw('');setKeys(null);setVisible(null);setMessage('');};
 useEffect(()=>()=>controller.current?.abort(),[]);
 useEffect(()=>{
  if(!keys)return;
  const timer=window.setTimeout(clear,120000);
  window.addEventListener('pagehide',clear);
  return()=>{window.clearTimeout(timer);window.removeEventListener('pagehide',clear);};
 },[keys]);
 async function redeem(){
   const tagEntry=parse(raw);if(!tagEntry||busy||disabled||used.current||controller.current)return;
   setRaw('');setBusy(true);setMessage('');const ac=new AbortController();controller.current=ac;
   try{
    const response=await fetch(url,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
     headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'recover-own-card',cardId,tagEntry}),signal:ac.signal});
    if(response.status===428){setMessage(c.signIn);return;}
    if(!response.ok)throw Error();
    const out=await response.json();
    if(!out||Object.keys(out).length!==2||!key(out.metaKey)||!key(out.readKey)||out.metaKey===out.readKey)throw Error();
    if(!ac.signal.aborted){used.current=true;setKeys({metaKey:out.metaKey,readKey:out.readKey});}
   }catch{if(!ac.signal.aborted)setMessage(c.failed);}
   finally{controller.current=null;if(!ac.signal.aborted)setBusy(false);}
 }
 if(!open)return used.current?null:<button type="button" className="button button--outline" disabled={disabled} onClick={()=>setOpen(true)}>{c.open}</button>;
 return <div className="notice-box" aria-busy={busy}><h4>{c.heading}</h4>
  {!keys&&!fresh?<p>{c.signIn}</p>:!keys?<div>
   <p>{c.scan}</p><label className="field-label">{c.url}<input value={raw} onChange={event=>setRaw(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();}}} maxLength={240} autoComplete="off" spellCheck={false} disabled={busy}/></label>
   <button type="button" className="button button--primary" disabled={busy||disabled||!parse(raw)} onClick={event=>{event.preventDefault();event.stopPropagation();void redeem();}}>{c.retrieve}</button>
  </div>:<>
   <p>{c.warning}</p>
   {([['metaKey',c.key1],['readKey',c.key2]] as const).map(([field,label])=><div key={field}>
    <label className="field-label">{label}<input type={visible===field?'text':'password'} value={keys[field]} readOnly autoComplete="off" spellCheck={false}/></label>
    <div className="form-actions"><button type="button" className="button button--outline" onClick={()=>setVisible(visible===field?null:field)}>{visible===field?c.hide:c.show}</button>
     <button type="button" className="button button--outline" onClick={async()=>{try{await navigator.clipboard.writeText(keys[field]);setMessage(c.copied);}catch{setVisible(field);}}}>{c.copy}</button></div>
   </div>)}
  </>}
  {message&&<p role="status">{message}</p>}
  <button type="button" className="button button--outline" disabled={busy} onClick={clear}>{c.close}</button>
 </div>;
}
