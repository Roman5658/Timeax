import {StationaryBreakSettings,isCardBreakConfig,type CardBreakConfig} from './StationaryBreakSettings';
import {stationaryNavigation} from './stationary-card-navigation-copy';
import {useEffect,useState} from 'react';
import {NfcPlanWindow,type PlanWindow} from './NfcPlanWindow';
import {OwnedCardRecovery} from './OwnedCardRecovery';
import {stationaryCardTapEvidence,stationaryCardWriteTemplate,stationaryCardScanIssue} from './stationary-card-links';
import {stationaryDetachCopy,stationaryDetachFallback} from './stationary-card-detach';
import {sdmCopy} from './stationary-card-setup-copy';
type Mode=null|'manual'|'leader'|'nfc_stationary'|'nfc_terminal';
type Site={organizationId:string;worksiteId:string;mode:Mode;planWindow?:PlanWindow;recovery?:{cardId:string;fresh:boolean};cards:{id:string;verifiedAt:string;breakConfig?:CardBreakConfig}[]};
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
 ru:['1. Запиши карту в NFC Utils','2. Проверь карту в Timeax','В NFC Utils нажми «Прочитать тег» и приложи карту. Скопируй строку URL целиком в поле ниже. Не открывай и не пересылай её.','Эта ссылка не подходит к текущей привязке. Считай карту ещё раз и вставь только URL, без лишних символов.','Время настройки истекло. Карта не была включена, режим учёта не изменён.','После закрытия формы можно продолжить проверку из того же браузера до окончания срока настройки. Ключи повторно не показываются.','Карта не прошла проверку. Приложи её ещё раз и вставь новую ссылку.','Проверь карту дважды. До включения карты текущий способ учёта не меняется.'],
 pl:['1. Zapisz kartę w NFC Utils','2. Sprawdź kartę w Timeax','W NFC Utils wybierz odczyt i zbliż kartę. Wklej cały adres URL poniżej. Nie otwieraj go ani nie przesyłaj.','Adres nie pasuje do tego powiązania. Odczytaj kartę ponownie i wklej sam URL, bez dodatkowych znaków.','Konfiguracja wygasła. Karta nie została włączona, a tryb zapisu się nie zmienił.','Po zamknięciu formularza możesz wznowić sprawdzanie w tej samej przeglądarce przed wygaśnięciem konfiguracji. Klucze nie są wyświetlane ponownie.','Weryfikacja się nie powiodła. Zbliż kartę ponownie i wklej nowy adres.','Sprawdź kartę dwukrotnie. Do jej włączenia obecny tryb zapisu się nie zmieni.'],
 en:['1. Write the card in NFC Utils','2. Verify the card in Timeax','In NFC Utils select Read Tag and tap the card. Paste the whole URL below. Do not open or share it.','This URL does not match this setup. Read the card again and paste only the URL, without extra characters.','Setup expired. The card was not enabled, and recording mode is unchanged.','If you close this form, resume verification in the same browser before this setup expires. Keys are not shown again.','The card could not be verified. Tap it again and paste the new URL.','Verify the card twice. The current recording method stays in place until the card is enabled.'],
 uk:['1. Запиши картку в NFC Utils','2. Перевір картку в Timeax','У NFC Utils натисни «Зчитати мітку» та піднеси картку. Встав увесь URL у поле нижче. Не відкривай і не пересилай його.','Це посилання не відповідає поточному прив’язанню. Зчитай картку ще раз і встав лише URL, без зайвих символів.','Час налаштування минув. Картка не ввімкнена, спосіб обліку не змінився.','Після закриття форми перевірку можна продовжити в тому самому браузері до завершення строку налаштування. Ключі повторно не показуються.','Картку не вдалося перевірити. Піднеси її ще раз і встав нове посилання.','Перевір картку двічі. Спосіб обліку не зміниться, доки ти не ввімкнеш картку.'],
} as const;
const connectedLabels={
 ru:['Ручной ввод новых смен отключится только для работников твоего агентства на этой площадке.','Без карты запись идёт по настройке завода. Ниже можно выбрать план для своего агентства.'],
 pl:['Ręczne wpisywanie nowych zmian zostanie wyłączone tylko pracownikom Twojej agencji na tym stanowisku.','Bez karty obowiązuje ustawienie zakładu. Poniżej możesz wybrać plan swojej agencji.'],
 en:['Manual entry for new shifts will be disabled only for your agency’s workers at this site.','Without the card, the factory’s setting applies. Below you can select your agency’s planned method.'],
 uk:['Ручне внесення нових змін вимкнеться лише для працівників твоєї агенції на цій ділянці.','Без картки діє налаштування заводу. Нижче можна вибрати план своєї агенції.'],
} as const;
const uuid=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const hex=(v:unknown,n:number)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/i.test(v)&&!/^0+$/.test(v);
const cardLinkCopy={
 ru:{write:'Ссылка для записи на карту',copy:'Скопировать ссылку',resume:'Если карта уже записана, не перезаписывай её. Для проверки приложи телефон и вставь свежую ссылку ниже.'},
 pl:{write:'Link do zapisania na karcie',copy:'Skopiuj link',resume:'Jeśli karta jest już zapisana, nie zapisuj jej ponownie. Zbliż telefon i wklej poniżej nowy adres odczytu.'},
 en:{write:'Link to write to the card',copy:'Copy link',resume:'If the card is already programmed, do not write it again. Tap it and paste a fresh scan URL below.'},
 uk:{write:'Посилання для запису на картку',copy:'Скопіювати посилання',resume:'Якщо картку вже записано, не перезаписуй її. Приклади телефон і встав нове посилання нижче.'},
} as const;
const readTap=(raw:string,setup:string)=>stationaryCardTapEvidence(raw,setup,window.location.origin);

export function StationaryCardSettings({organizationId,worksiteId,language,disabled,connected,showSetup,onMode,ownerKind='agency'}:{
 organizationId:string;worksiteId:string;language:string;disabled?:boolean;connected?:boolean;showSetup:boolean;onMode:(mode:Mode)=>void;ownerKind?:'agency'|'factory';
}){
 const c=Object.hasOwn(labels,language)?labels[language as keyof typeof labels]:labels.en;
 const connectedCopy=Object.hasOwn(connectedLabels,language)?connectedLabels[language as keyof typeof connectedLabels]:connectedLabels.en;
 const detach=Object.hasOwn(stationaryDetachCopy,language)?stationaryDetachCopy[language as keyof typeof stationaryDetachCopy]:stationaryDetachCopy.en;
 const linkCopy=Object.hasOwn(cardLinkCopy,language)?cardLinkCopy[language as keyof typeof cardLinkCopy]:cardLinkCopy.en;
 const sdm=Object.hasOwn(sdmCopy,language)?sdmCopy[language as keyof typeof sdmCopy]:sdmCopy.en;
 const controls=Object.hasOwn(transferLabels,language)?transferLabels[language as keyof typeof transferLabels]:transferLabels.en;
 const help=Object.hasOwn(setupLabels,language)?setupLabels[language as keyof typeof setupLabels]:setupLabels.en;
 const url='/api/'+(ownerKind==='factory'?'factory-profile':'agency-profile')+'/'+organizationId+'/worksite/'+worksiteId+'/stationary-card';
 const resumeCopy=language==='ru'?['Продолжить привязку','Незавершённая привязка недоступна. Проверь, что открыто то же производство и тот же аккаунт.']:
  language==='pl'?['Wznów parowanie','Nie ma dostępnego parowania. Sprawdź konto i zakład.']:
  language==='uk'?['Продовжити прив’язку','Незавершена прив’язка недоступна. Перевір обліковий запис і виробництво.']:
  ['Resume pairing','No pending pairing is available. Check the account and worksite.'];
 const [shown,setShown]=useState<null|'metaKey'|'readKey'>(null);
 async function copySetup(value:string,success:string=controls[3]){
  try{await navigator.clipboard.writeText(value);setMessage(success);}
  catch{setMessage(controls[4]);}
 }
 const [site,setSite]=useState<Site|null>(),[uid,setUid]=useState(''),[grant,setGrant]=useState<Grant|null>(null);
 const [scan,setScan]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[fallback,setFallback]=useState<'leader'|'manual'>('manual');
 const [detachId,setDetachId]=useState<string>();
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
   if(data?.error==='choose-fallback'||data?.error==='changed')throw Error(data.error);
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
 if(site===undefined)return showSetup?<p role="status">{c[23]}</p>:null;
 if(!site)return showSetup?<p role="status">{c[14]}</p>:null;
 if(!showSetup&&!site.cards.length&&!message)return null;
 const lastActive=site.mode==='nfc_stationary'&&site.cards.length===1;
 const currentSite=site;
 async function detachCard(cardId:string){
  let result:Site;
  try{
   result=settings(await request({action:'disable',cardId,
    fallback:stationaryDetachFallback(currentSite.mode,currentSite.cards.length,connected===true,ownerKind==='factory'?'manual':fallback)}));
  }catch(e){
   if(e instanceof Error&&['changed','choose-fallback'].includes(e.message)){
    // Another session changed the card list/mode. Refresh, but never retry a write.
    try{
     const fresh=settings(await request());setSite(fresh);
     if(fresh.mode!==currentSite.mode)onMode(fresh.mode);
    }catch{/* Leave the last authorized snapshot visible. */}
    setDetachId(undefined);setMessage(detach.changed);return;
   }
   throw e;
  }
  if(result.cards.some(card=>card.id===cardId))throw Error();
  setSite(result);setDetachId(undefined);setFallback('manual');setMessage(detach.done);
  if(result.mode!==currentSite.mode)onMode(result.mode);
 }
 const normalized=uid.replace(/[:-]/g,'').trim().toLowerCase();
 const template=grant?stationaryCardWriteTemplate(grant.cardUrl,window.location.origin):null;
 const scanIssue=grant?stationaryCardScanIssue(scan,grant.cardUrl,window.location.origin):null;
 function downloadTemplate(){
  if(!template)return;
  const link=document.createElement('a');
  const url=URL.createObjectURL(new Blob([template+'\n'],{type:'text/plain;charset=utf-8'}));
  link.href=url;link.download='Timeax-NFC-template.txt';
  document.body.append(link);link.click();link.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),30_000);
 }
 return <section className="notice-box" aria-busy={busy}><h3>{c[0]}</h3>
  {site.cards.map(card=><div key={card.id}><small>{new Date(card.verifiedAt).toLocaleString(language)}</small>
   {isCardBreakConfig(card.breakConfig)&&<StationaryBreakSettings key={organizationId+':'+worksiteId+':'+card.id} config={card.breakConfig}
    language={language} busy={busy||disabled===true} cardId={card.id}
    save={(mode,revision)=>void act(async()=>{
     try{setSite(settings(await request({action:'save-break-mode',cardId:card.id,mode,revision})))}
     catch(e){if(e instanceof Error&&e.message==='changed'){setSite(settings(await request()))}throw e}
    })}
    read={(day,signal,cursor)=>request({...(cursor?{cursor}:{}),action:'read-break-journal',cardId:card.id,day},signal)}/>}
   {showSetup&&site.mode!=='nfc_stationary'&&<button type="button" className="button button--primary" disabled={busy||disabled} onClick={()=>void act(async()=>{
    const result=settings(await request({action:'activate',cardId:card.id}));
    setSite(result);onMode(result.mode);
   })}>{c[11]}</button>}
   {detachId===card.id?<div role="group" aria-label={detach.confirm}>
    <p><strong>{detach.confirm}</strong> {detach.effect}</p>
    {lastActive&&(connected?<p>{detach.connected}</p>:ownerKind==='factory'?<p>{c[17]}</p>:<label className="field-label">{detach.internal}
     <select disabled={busy||disabled} value={fallback} onChange={e=>setFallback(e.target.value==='leader'?'leader':'manual')}>
      <option value="manual">{c[17]}</option><option value="leader">{c[18]}</option>
     </select>
    </label>)}
    <div className="form-actions">
     <button type="button" className="button button--primary" disabled={busy||disabled} onClick={()=>void act(()=>detachCard(card.id))}>{detach.submit}</button>
     <button type="button" className="button button--outline" disabled={busy||disabled} onClick={()=>{setDetachId(undefined);setMessage('');}}>{detach.cancel}</button>
    </div>
   </div>:<button type="button" className="button button--outline" disabled={busy||disabled} onClick={()=>{setDetachId(card.id);setFallback('manual');setMessage('');}}>{detach.open}</button>}
  </div>)}
  {showSetup&&ownerKind==='agency'&&site.recovery&&uuid(site.recovery.cardId)&&typeof site.recovery.fresh==='boolean'&&site.cards.some(card=>card.id===site.recovery?.cardId)&&
   <OwnedCardRecovery cardId={site.recovery.cardId} fresh={site.recovery.fresh} url={url} language={language} disabled={busy||disabled}/>}
  {showSetup&&site.cards.length>0&&site.mode!=='nfc_stationary'&&<p className="muted-copy">{connected?connectedCopy[0]:c[21]}</p>}
  {showSetup&&ownerKind==='agency'&&site.mode==='nfc_stationary'&&site.planWindow&&<NfcPlanWindow value={site.planWindow} language={language} busy={busy||disabled===true}
   onSave={(planWindow,saved)=>void act(async()=>{
    const result=settings(await request({action:'save-plan-window',planWindow}));
    if(!result.planWindow||result.planWindow.enabled!==planWindow.enabled||
       result.planWindow.earlyMinutes!==planWindow.earlyMinutes||result.planWindow.lateMinutes!==planWindow.lateMinutes)throw Error();
    setSite(result);setMessage(saved);
   })}/>}
  {showSetup&&(!grant?<><p className="muted-copy">{(stationaryNavigation[language as keyof typeof stationaryNavigation]??stationaryNavigation.en)[2]}</p>
   <button type="button" className="button button--outline" disabled={busy||disabled} onClick={()=>void act(async()=>{
    try{
     const g=await request({action:'resume'}) as Grant;
     if(!/^[A-Za-z0-9_-]{43}$/.test(g.setup)||typeof g.firstRead!=='boolean'||'metaKey' in g||'readKey' in g||
        !Number.isFinite(Date.parse(g.expiresAt))||Date.parse(g.expiresAt)<=Date.now()||!stationaryCardWriteTemplate(g.cardUrl,window.location.origin))throw Error();
     setShown(null);setScan('');setGrant(g);
     if(g.firstRead)setMessage(c[9]);
    }catch{setMessage(resumeCopy[1]);}
   })}>{resumeCopy[0]}</button>
   <details><summary>{(stationaryNavigation[language as keyof typeof stationaryNavigation]??stationaryNavigation.en)[0]}</summary>
<label className="field-label">{c[2]}<input value={uid} autoComplete="off" maxLength={24} onChange={e=>setUid(e.target.value)} disabled={busy||disabled}/></label>
   <button type="button" className="button button--outline" disabled={busy||disabled||!hex(normalized,14)} onClick={()=>void act(async()=>{
    const g=await request({action:'prepare',uid:normalized}) as Grant;
    if(!/^[A-Za-z0-9_-]{43}$/.test(g.setup)||!hex(g.metaKey,32)||!hex(g.readKey,32)||g.metaKey===g.readKey||
       !Number.isFinite(Date.parse(g.expiresAt))||Date.parse(g.expiresAt)<=Date.now()||!stationaryCardWriteTemplate(g.cardUrl,window.location.origin))throw Error();
    setShown(null);setGrant(g);setUid('');
   })}>{c[1]}</button>
   </details></>:<>
    <p className="muted-copy">{({ru:'Настройка действует до',pl:'Konfiguracja ważna do',uk:'Налаштування діє до'} as Record<string,string>)[language]??'Setup expires at'}{' '}
     <time dateTime={grant.expiresAt}>{new Date(grant.expiresAt).toLocaleString(language,{dateStyle:'short',timeStyle:'short'})}</time></p>
    {grant.metaKey&&grant.readKey&&<><h4>{help[0]}</h4><p>{controls[6]}</p></>}
    {template&&!grant.firstRead&&<div><label className="field-label">{linkCopy.write}<input value={template}
      readOnly autoComplete="off" spellCheck={false}/></label>
     <p className="muted-copy">{sdm.transfer}</p>
     <div className="form-actions">
      <button type="button" className="button button--outline" onClick={()=>void copySetup(template,sdm.copied)}>{sdm.copy}</button>
      <button type="button" className="button button--outline" onClick={downloadTemplate}>{sdm.download}</button>
     </div>
    </div>}
    {grant.metaKey&&grant.readKey?([['metaKey',c[5]],['readKey',c[6]]] as const).map(([field,label])=>{
     const value=grant[field]??'';
     return <div key={field}>
      <label className="field-label">{label}<input value={value}
       type={shown===field?'text':'password'} readOnly autoComplete="off" spellCheck={false}/></label>
      <div className="form-actions">
       <button type="button" className="button button--outline" aria-pressed={shown===field}
        onClick={()=>setShown(current=>current===field?null:field)}>{shown===field?controls[1]:controls[0]}</button>
       <button type="button" className="button button--outline" onClick={()=>void copySetup(value)}>{controls[2]}</button>
      </div>
     </div>;
    }):<p className="muted-copy">{linkCopy.resume}</p>}
    <h4>{help[1]}</h4><p>{help[2]}</p><p className="muted-copy">{help[7]}</p>
    <label className="field-label">{c[7]}<input value={scan} onChange={e=>setScan(e.target.value)} maxLength={240} autoComplete="off" disabled={busy||disabled}/></label>
    {scan.trim()&&!readTap(scan,grant.cardUrl)&&<p role="status">{scanIssue?sdm[scanIssue]:help[3]}</p>}
    <button type="button" className="button button--primary" disabled={busy||disabled||!readTap(scan,grant.cardUrl)} onClick={()=>void act(async()=>{
     const tagEntry=readTap(scan,grant.cardUrl);if(!tagEntry)throw Error();
     setScan('');
     const p=await request({action:'verify',setup:grant.setup,tagEntry});
     if(p.state==='first-read'){setGrant({...grant,firstRead:true,metaKey:undefined,readKey:undefined});setShown(null);setMessage(c[9]);return;}
     if(p.state!=='verified'||!uuid(p.id))throw Error();
     setGrant(null);setMessage(c[10]);setSite(settings(await request()));
    })}>{c[8]}</button>
    <button type="button" className="button button--outline" disabled={busy} onClick={()=>{setGrant(null);setScan('');setMessage('');}}>{({ru:'Свернуть настройку',pl:'Zamknij formularz',uk:'Згорнути налаштування'} as Record<string,string>)[language]??'Close setup'}</button>
  </>)}
  {message&&<p role="status">{message}</p>}
 </section>;
}
