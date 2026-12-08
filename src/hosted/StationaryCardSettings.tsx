import {useEffect,useState} from 'react';
type Mode=null|'manual'|'leader'|'nfc_stationary'|'nfc_terminal';
type Site={organizationId:string;worksiteId:string;mode:Mode;recoverWriteKeys?:boolean;cards:{id:string;verifiedAt:string}[]};
type Grant={setup:string;expiresAt:string;cardUrl:string;metaKey?:string;readKey?:string;firstRead?:boolean};
const labels={
 ru:['Карта на производстве','Привязать карту','Заводской номер NTAG 424 DNA','Открой настройку NTAG 424 DNA в приложении для записи карты. Защищённую ссылку и два ключа используй только там. Мастер-ключ не меняй без резервной копии.','Ссылка для карты','Ключ метаданных','Ключ подписи','Ссылка после касания','Проверить касание','Нужно ещё одно касание карты.','Карта привязана. Теперь можно включить запись через карту.','Включить запись через карту','Отключить карту','Не получилось. Проверь данные и текущий статус карты.','Метка NFC ещё недоступна на этой площадке. Режим записи не изменён.','Режим без карты','Не менять режим','Ручная запись','Запись руководителем','Открытая смена не даёт отключить карту. Сначала закройте её.','Выбери, кто будет записывать часы после отключения карты.','Ручная запись отключится только для этой площадки.','Отменить настройку','Проверяем карты…'],
 pl:['Karta w zakładzie','Powiąż kartę','Numer seryjny NTAG 424 DNA','Otwórz ustawienia NTAG 424 DNA w aplikacji do zapisu karty. Użyj w niej chronionego linku i dwóch kluczy. Nie zmieniaj klucza głównego bez kopii.','Link karty','Klucz metadanych','Klucz podpisu','Link po zbliżeniu','Sprawdź odczyt','Zbliż telefon do karty jeszcze raz.','Karta powiązana. Można włączyć rejestrację kartą.','Włącz rejestrację kartą','Wyłącz kartę','Nie udało się. Sprawdź dane i bieżący stan karty.','NFC nie jest dostępne w tym zakładzie. Tryb zapisu nie został zmieniony.','Tryb bez karty','Nie zmieniaj trybu','Zapis ręczny','Zapis przez kierownika','Nie można wyłączyć karty z otwartą zmianą. Najpierw ją zamknij.','Wybierz, kto zapisze godziny po wyłączeniu karty.','Zapis ręczny zostanie wyłączony tylko w tym zakładzie.','Anuluj konfigurację','Sprawdzamy karty…'],
 en:['Worksite card','Pair card','NTAG 424 DNA serial number','Open the NTAG 424 DNA settings in your card-writing app. Use the protected link and two keys there only. Keep the master key backed up before changing it.','Card link','Metadata key','Signature key','Link read from the card','Verify scan','Tap the card once more.','Card paired. You can now turn on card recording.','Enable card recording','Disable card','That did not work. Check the details and current card status.','NFC is unavailable at this site. Recording mode is unchanged.','Mode without card','Keep current mode','Manual entry','Leader entry','This card has an open shift. Close it before disabling the card.','Choose who will record hours after disabling the card.','Manual entry will be disabled only for this site.','Cancel setup','Checking cards…'],
 uk:['Картка на виробництві','Прив’язати картку','Серійний номер NTAG 424 DNA','Відкрий налаштування NTAG 424 DNA у застосунку для запису картки. Захищене посилання і два ключі використовуй лише там. Не змінюй головний ключ без резервної копії.','Посилання для картки','Ключ метаданих','Ключ підпису','Посилання після дотику','Перевірити дотик','Приклади телефон до картки ще раз.','Картку прив’язано. Тепер можна ввімкнути запис через картку.','Увімкнути запис через картку','Вимкнути картку','Не вдалося. Перевір дані й стан картки.','NFC недоступне на цій ділянці. Режим запису не змінено.','Режим без картки','Не змінювати режим','Ручний запис','Запис керівником','На картці є відкрита зміна. Спочатку закрий її.','Обери, хто записуватиме години після вимкнення картки.','Ручний запис вимкнеться лише для цієї ділянки.','Скасувати налаштування','Перевіряємо картки…']
} as const;
const transferLabels={
 ru:['Показать','Скрыть','Копировать','Скопировано','Не удалось скопировать. Покажи поле и выдели текст вручную.','Шаблон для SDM','В NFC Utils: «Ключ метаданных» → ключ 1, «Ключ подписи» → ключ 2. Ключ 0 не меняй. В SDM вставь шаблон в поле «Свой шаблон». Настройка действует 24 часа.'],
 pl:['Pokaż','Ukryj','Kopiuj','Skopiowano','Nie udało się skopiować. Pokaż pole i zaznacz tekst ręcznie.','Szablon SDM','W NFC Utils przypisz klucz metadanych do klucza 1, a klucz podpisu do klucza 2. Nie zmieniaj klucza 0. Szablon wklej w SDM jako własny szablon. Konfiguracja jest ważna 24 godziny.'],
 en:['Show','Hide','Copy','Copied','Could not copy. Reveal the field and select the text manually.','SDM template','In NFC Utils put the metadata key in slot 1 and the signature key in slot 2. Do not change key 0. In SDM, paste the link in Custom Template. Setup expires after 24 hours.'],
 uk:['Показати','Приховати','Копіювати','Скопійовано','Не вдалося скопіювати. Покажи поле й виділи текст вручну.','Шаблон для SDM','У NFC Utils запиши ключ метаданих у слот 1, а ключ підпису в слот 2. Ключ 0 не змінюй. У SDM встав посилання в поле власного шаблону. Налаштування діє 24 години.'],
} as const;
const setupLabels = {
 ru:['1. Запиши карту в NFC Utils','2. Проверь карту в Timeax','В NFC Utils нажми «Прочитать тег» и приложи карту. Скопируй строку URL целиком в поле ниже. Не открывай и не пересылай её.','Эта ссылка не подходит к текущей привязке. Считай карту ещё раз и вставь только URL, без лишних символов.','Время настройки истекло. Карта не была включена, режим учёта не изменён.','После закрытия формы можно продолжить проверку из того же браузера в течение часа. Ключи повторно не показываются.','Карта не прошла проверку. Приложи её ещё раз и вставь новую ссылку.','Проверь карту дважды. До включения карты текущий способ учёта не меняется.'],
 pl:['1. Zapisz kartę w NFC Utils','2. Sprawdź kartę w Timeax','W NFC Utils wybierz odczyt i zbliż kartę. Wklej cały adres URL poniżej. Nie otwieraj go ani nie przesyłaj.','Adres nie pasuje do tego powiązania. Odczytaj kartę ponownie i wklej sam URL, bez dodatkowych znaków.','Konfiguracja wygasła. Karta nie została włączona, a tryb zapisu się nie zmienił.','Po zamknięciu formularza możesz wznowić sprawdzanie w tej samej przeglądarce w ciągu godziny. Klucze nie są wyświetlane ponownie.','Weryfikacja się nie powiodła. Zbliż kartę ponownie i wklej nowy adres.','Sprawdź kartę dwukrotnie. Do jej włączenia obecny tryb zapisu się nie zmieni.'],
 en:['1. Write the card in NFC Utils','2. Verify the card in Timeax','In NFC Utils select Read Tag and tap the card. Paste the whole URL below. Do not open or share it.','This URL does not match this setup. Read the card again and paste only the URL, without extra characters.','Setup expired. The card was not enabled, and recording mode is unchanged.','If you close this form, resume verification in the same browser within an hour. Keys are not shown again.','The card could not be verified. Tap it again and paste the new URL.','Verify the card twice. The current recording method stays in place until the card is enabled.'],
 uk:['1. Запиши картку в NFC Utils','2. Перевір картку в Timeax','У NFC Utils натисни «Зчитати мітку» та піднеси картку. Встав увесь URL у поле нижче. Не відкривай і не пересилай його.','Це посилання не відповідає поточному прив’язанню. Зчитай картку ще раз і встав лише URL, без зайвих символів.','Час налаштування минув. Картка не ввімкнена, спосіб обліку не змінився.','Після закриття форми перевірку можна продовжити в тому самому браузері протягом години. Ключі повторно не показуються.','Картку не вдалося перевірити. Піднеси її ще раз і встав нове посилання.','Перевір картку двічі. Спосіб обліку не зміниться, доки ти не ввімкнеш картку.'],
} as const;
const uuid=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const hex=(v:unknown,n:number)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/i.test(v)&&!/^0+$/.test(v);
const matchTap=/^#tap=([a-f0-9]{32}[.][a-f0-9]{32}[.][a-f0-9]{16})$/i;

function readTap(raw:string,expected:string){
 try{
  const a=new URL(raw.trim()),b=new URL(expected);
  if(a.origin!==window.location.origin||a.pathname!==b.pathname||a.search||a.username||a.password)return null;
  const val=matchTap.exec(a.hash)?.[1];
  return val&&val.slice(0,32).toLowerCase()===b.hash.slice(5,37).toLowerCase()?val:null;
 }catch{return null;}
}

export function StationaryCardSettings({organizationId,worksiteId,language,disabled,onMode}:{
 organizationId:string;worksiteId:string;language:string;disabled?:boolean;onMode:(mode:Mode)=>void;
}){
 const c=Object.hasOwn(labels,language)?labels[language as keyof typeof labels]:labels.en;
 const controls=Object.hasOwn(transferLabels,language)?transferLabels[language as keyof typeof transferLabels]:transferLabels.en;
 const help=Object.hasOwn(setupLabels,language)?setupLabels[language as keyof typeof setupLabels]:setupLabels.en;
 const url='/api/agency-profile/'+organizationId+'/worksite/'+worksiteId+'/stationary-card';
 const resumeCopy=language==='ru'?['Продолжить привязку','Незавершённая привязка недоступна. Проверь, что открыто то же производство и тот же аккаунт.']:
  language==='pl'?['Wznów parowanie','Nie ma dostępnego parowania. Sprawdź konto i zakład.']:
  language==='uk'?['Продовжити прив’язку','Незавершена прив’язка недоступна. Перевір обліковий запис і виробництво.']:
  ['Resume pairing','No pending pairing is available. Check the account and worksite.'];
 const recoveryCopy=language==='ru'?['Восстановить старые ключи карты','Старый ключ 1','Старый ключ 2','Это ключи прошлой настройки. Сначала проверь их на карте. Не отправляй ключи или скриншоты.']:
  language==='pl'?['Odzyskaj poprzednie klucze karty','Poprzedni klucz 1','Poprzedni klucz 2','Najpierw sprawdź klucze na karcie. Nie udostępniaj ich.']:
  language==='uk'?['Відновити старі ключі картки','Старий ключ 1','Старий ключ 2','Спочатку перевір ключі на картці. Не надсилай їх.']:
  ['Recover previous card keys','Previous key 1','Previous key 2','Check these keys on the card first. Do not share them.'];
 const [oldShown,setOldShown]=useState<number|null>(null);
 const [oldKeys,setOldKeys]=useState<null|[string,string]>(null);
 useEffect(()=>{
  if(!oldKeys)return;
  const timer=window.setTimeout(()=>setOldKeys(null),5*60*1000);
  return()=>window.clearTimeout(timer);
 },[oldKeys]);
 useEffect(()=>{setOldKeys(null);},[url]);
 const [shown,setShown]=useState<null|'metaKey'|'readKey'>(null);
 async function copySetup(value:string){
  try{await navigator.clipboard.writeText(value);setMessage(controls[3]);}
  catch{setMessage(controls[4]);}
 }
 const [site,setSite]=useState<Site|null>(),[uid,setUid]=useState(''),[grant,setGrant]=useState<Grant|null>(null);
 const [scan,setScan]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[fallback,setFallback]=useState<null|'leader'|'manual'>(null);
 function settings(x:Site):Site{
  if(!x||x.organizationId!==organizationId||x.worksiteId!==worksiteId||
     ![null,'manual','leader','nfc_terminal','nfc_stationary'].includes(x.mode)||
     !Array.isArray(x.cards)||x.cards.length>50||x.cards.some(k=>!uuid(k.id)||!Number.isFinite(Date.parse(k.verifiedAt))))throw Error();
  return x;
 }
 async function request(input?:object,signal?:AbortSignal){
  const res=await fetch(url,{method:input?'POST':'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal,
   ...(input?{headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}:{})});
  const data=await res.json();
  if(!res.ok){
   if(data?.error==='shift-open')throw Error('shift-open');
   if(data?.error==='choose-fallback')throw Error('choose-fallback');
   if(data?.error==='setup-unavailable'||data?.error==='retap')throw Error(data.error);
   throw Error('unavailable');
  }
  return data;
 }
 useEffect(()=>{
  const controller=new AbortController();
  void request(undefined,controller.signal).then(p=>{if(!controller.signal.aborted)setSite(settings(p));})
   .catch(()=>{if(!controller.signal.aborted)setSite(null);});
  return()=>controller.abort();
 },[url]);
 useEffect(()=>{
  if(!grant)return;
  const timer=window.setTimeout(()=>{setGrant(null);setScan('');setMessage(help[4]);},Math.max(0,Date.parse(grant.expiresAt)-Date.now()));
  return()=>window.clearTimeout(timer);
 },[grant,help]);
 async function act(action:()=>Promise<void>){
  if(busy||disabled)return;
  setBusy(true);setMessage('');
  try{await action();}
  catch(e){setMessage(e instanceof Error&&e.message==='shift-open'?c[19]:e instanceof Error&&e.message==='choose-fallback'?c[20]:e instanceof Error&&e.message==='setup-unavailable'?help[4]:e instanceof Error&&e.message==='retap'?help[6]:c[13]);}
  finally{setBusy(false);}
 }
 if(site===undefined)return <p role="status">{c[23]}</p>;
 if(!site)return <p role="status">{c[14]}</p>;
 const normalized=uid.replace(/[:-]/g,'').trim().toLowerCase();
 return <section className="notice-box" aria-busy={busy}><h3>{c[0]}</h3>
  {site.cards.map(card=><div key={card.id}><small>{new Date(card.verifiedAt).toLocaleString(language)}</small>
   {site.mode!=='nfc_stationary'&&<button type="button" className="button button--primary" disabled={busy||disabled} onClick={()=>void act(async()=>{
    const result=settings(await request({action:'activate',cardId:card.id}));
    setSite(result);onMode(result.mode);
   })}>{c[11]}</button>}
   <button type="button" className="button button--outline" disabled={busy||disabled} onClick={()=>void act(async()=>{
    const result=settings(await request({action:'disable',cardId:card.id,fallback:site.mode==='nfc_stationary'&&site.cards.length===1?fallback:null}));
    setSite(result);onMode(result.mode);setFallback(null);
   })}>{c[12]}</button></div>)}
  {site.cards.length===1&&site.mode==='nfc_stationary'&&<label className="field-label">{c[15]}<select value={fallback??''} onChange={e=>setFallback(e.target.value==='manual'?'manual':e.target.value==='leader'?'leader':null)}>
   <option value="">{c[16]}</option><option value="manual">{c[17]}</option><option value="leader">{c[18]}</option>
  </select></label>}
  {site.cards.length>0&&site.mode!=='nfc_stationary'&&<p className="muted-copy">{c[21]}</p>}
  {site.recoverWriteKeys===true&&<div className="notice-box">
   {!oldKeys?<button type="button" className="button button--outline" disabled={busy||disabled} onClick={()=>void act(async()=>{
    const r=await request({action:'recover-write-keys'});
    if(!hex(r?.previousMetaKey,32)||!hex(r?.previousReadKey,32))throw Error();
    setOldShown(null);setOldKeys([r.previousMetaKey,r.previousReadKey]);
   })}>{recoveryCopy[0]}</button>:<>
    <p>{recoveryCopy[3]}</p>
    {oldKeys.map((key,i)=><div key={i}><label className="field-label">{recoveryCopy[i+1]}<input value={key} type={oldShown===i?"text":"password"} readOnly autoComplete="off" spellCheck={false}/></label>
     <button type="button" className="button button--outline" aria-pressed={oldShown===i} onClick={()=>setOldShown(x=>x===i?null:i)}>{oldShown===i?controls[1]:controls[0]}</button><button type="button" className="button button--outline" onClick={()=>void copySetup(key)}>{controls[2]}</button></div>)}
    <button type="button" className="button button--outline" onClick={()=>setOldKeys(null)}>{controls[1]}</button>
   </>}
  </div>}
  {!grant?<><p className="muted-copy">{help[5]}</p><label className="field-label">{c[2]}<input value={uid} autoComplete="off" maxLength={24} onChange={e=>setUid(e.target.value)} disabled={busy||disabled}/></label>
   <button type="button" className="button button--outline" disabled={busy||disabled||!hex(normalized,14)} onClick={()=>void act(async()=>{
    const g=await request({action:'prepare',uid:normalized}) as Grant;
    if(!/^[A-Za-z0-9_-]{43}$/.test(g.setup)||!hex(g.metaKey,32)||!hex(g.readKey,32)||g.metaKey===g.readKey||
       !Number.isFinite(Date.parse(g.expiresAt))||Date.parse(g.expiresAt)<=Date.now()||!readTap(g.cardUrl,g.cardUrl))throw Error();
    setShown(null);setGrant(g);setUid('');
   })}>{c[1]}</button>
   <button type="button" className="button button--outline" disabled={busy||disabled} onClick={()=>void act(async()=>{
    try{
     const g=await request({action:'resume'}) as Grant;
     if(!/^[A-Za-z0-9_-]{43}$/.test(g.setup)||typeof g.firstRead!=='boolean'||'metaKey' in g||'readKey' in g||
        !Number.isFinite(Date.parse(g.expiresAt))||Date.parse(g.expiresAt)<=Date.now()||!readTap(g.cardUrl,g.cardUrl))throw Error();
     setShown(null);setScan('');setGrant(g);
     if(g.firstRead)setMessage(c[9]);
    }catch{setMessage(resumeCopy[1]);}
   })}>{resumeCopy[0]}</button></>:<>
    {grant.metaKey&&grant.readKey&&<><h4>{help[0]}</h4><p>{controls[6]}</p>
    {([['cardUrl',controls[5]],['metaKey',c[5]],['readKey',c[6]]] as const).map(([field,label])=>{
     const value=field==='cardUrl'?grant.cardUrl.replace(/[.]0{32}[.]0{16}$/u,'.{picc}.{cmac}'):grant[field]??'';
     return <div key={field}>
      <label className="field-label">{label}<input value={value}
       type={field==='cardUrl'||shown===field?'text':'password'} readOnly autoComplete="off" spellCheck={false}/></label>
      <div className="form-actions">
       {field!=='cardUrl'&&<button type="button" className="button button--outline" aria-pressed={shown===field}
        onClick={()=>setShown(current=>current===field?null:field)}>{shown===field?controls[1]:controls[0]}</button>}
       <button type="button" className="button button--outline" onClick={()=>void copySetup(value)}>{controls[2]}</button>
      </div>
     </div>;
    })}</>}
    <h4>{help[1]}</h4><p>{help[2]}</p><p className="muted-copy">{help[7]}</p>
    <label className="field-label">{c[7]}<input value={scan} onChange={e=>setScan(e.target.value)} maxLength={240} autoComplete="off" disabled={busy||disabled}/></label>
    {scan.trim()&&!readTap(scan,grant.cardUrl)&&<p role="status">{help[3]}</p>}
    <button type="button" className="button button--primary" disabled={busy||disabled||!readTap(scan,grant.cardUrl)} onClick={()=>void act(async()=>{
     const tagEntry=readTap(scan,grant.cardUrl);if(!tagEntry)throw Error();
     setScan('');
     const p=await request({action:'verify',setup:grant.setup,tagEntry});
     if(p.state==='first-read'){setGrant({...grant,firstRead:true,metaKey:undefined,readKey:undefined});setShown(null);setMessage(c[9]);return;}
     if(p.state!=='verified'||!uuid(p.id))throw Error();
     setGrant(null);setMessage(c[10]);setSite(settings(await request()));
    })}>{c[8]}</button>
    <button type="button" className="button button--outline" disabled={busy} onClick={()=>{setGrant(null);setScan('');setMessage('');}}>{({ru:'Свернуть настройку',pl:'Zamknij formularz',uk:'Згорнути налаштування'} as Record<string,string>)[language]??'Close setup'}</button>
  </>}
  {message&&<p role="status">{message}</p>}
 </section>;
}
