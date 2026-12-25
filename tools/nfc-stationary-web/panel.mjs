const copy={
 pl:{heading:'Rejestracja zmiany',locked:'Przyłóż telefon do karty w zakładzie, aby odblokować przycisk.',check:'Sprawdzamy kartę i Twoje uprawnienia…',start:'Rozpocznij zmianę',end:'Zakończ zmianę',ready:'Potwierdź wybraną czynność.',saving:'Zapisujemy…',started:'Początek zapisany. Aby zakończyć zmianę, ponownie przyłóż telefon do karty.',ended:'Koniec zapisany. Zmiana jest już w ewidencji czasu pracy.',retap:'Nie udało się potwierdzić karty. Przyłóż telefon ponownie.',login:'Zaloguj się do Timeax',signin:'Zaloguj się jako pracownik i ponownie przyłóż telefon do karty.',cabinet:'Wróć do Timeax',off:'Rejestracja z karty nie jest włączona.',unknown:'Nie udało się potwierdzić zapisu. Sprawdź status w Timeax, zanim spróbujesz ponownie.',confirm:'Potwierdź zmianę'},
 ru:{heading:'Отметка смены',locked:'Приложи телефон к карте на заводе, чтобы активировать кнопку.',check:'Проверяем карту и доступ…',start:'Начать смену',end:'Закончить смену',ready:'Подтверди действие.',saving:'Записываем…',started:'Начало записано. В конце смены ещё раз приложи телефон к карте.',ended:'Конец записан. Полная смена уже в табеле.',retap:'Не удалось подтвердить карту. Приложи телефон ещё раз.',login:'Войти в Timeax',signin:'Войди как работник и снова приложи телефон к карте.',cabinet:'Вернуться в Timeax',off:'Запись смен по карте пока не включена.',unknown:'Не удалось подтвердить запись. Проверь статус в Timeax перед повтором.',confirm:'Подтвердить смену'},
 uk:{heading:'Відмітка зміни',locked:'Піднеси телефон до картки на заводі, щоб активувати кнопку.',check:'Перевіряємо картку й доступ…',start:'Почати зміну',end:'Завершити зміну',ready:'Підтвердь дію.',saving:'Записуємо…',started:'Початок записано. Наприкінці зміни знову піднеси телефон до картки.',ended:'Кінець записано. Повна зміна вже в табелі.',retap:'Не вдалося підтвердити картку. Піднеси телефон ще раз.',login:'Увійти в Timeax',signin:'Увійди як працівник і ще раз піднеси телефон до картки.',cabinet:'Повернутися до Timeax',off:'Запис змін за карткою не ввімкнено.',unknown:'Не вдалося підтвердити запис. Перевір статус у Timeax перед повтором.',confirm:'Підтвердити зміну'},
 en:{heading:'Clock in or out',locked:'Tap the factory card with your phone to unlock the button.',check:'Checking the card and your access…',start:'Start shift',end:'End shift',ready:'Confirm this action.',saving:'Saving…',started:'Start saved. Tap the card again at the end of the shift.',ended:'End saved. The completed shift is in your timesheet.',retap:'The card could not be verified. Tap it again.',login:'Sign in to Timeax',signin:'Sign in as a worker and tap the card again.',cabinet:'Back to Timeax',off:'Clocking in by card is not enabled.',unknown:'The result is uncertain. Check your status in Timeax before trying again.',confirm:'Confirm shift'},
};

const overlapCopy={
 pl:'Na ten czas masz już zapisaną zmianę. Nie utworzono nowej. Sprawdź godziny w Timeax.',
 ru:'На это время уже записана смена. Новая смена не создана. Проверь часы в Timeax.',
 uk:'На цей час уже записано зміну. Нову зміну не створено. Перевір години в Timeax.',
 en:'A shift is already recorded for this time. No new shift was created. Check your hours in Timeax.',
};
for(const [lang,message] of Object.entries(overlapCopy))copy[lang].overlap=message;

const offlineCopy={
 pl:['Odbicie zostanie zapisane na telefonie.','Zapisano na telefonie. Po odzyskaniu połączenia otwórz ponownie to okno.','Odbicie przesłane do Timeax.','Nie udało się zapisać lokalnie. Sprawdź dostęp lub skontaktuj się z przełożonym.','Poprzednie odbicie oczekuje na wysłanie.'],
 ru:['Отметка будет сохранена в телефоне.','Отметка сохранена в телефоне. При восстановлении связи открой это же окно.','Отметка доставлена в Timeax.','Не удалось сохранить в телефоне. Проверь доступ или сообщи руководителю.','Предыдущая отметка ожидает отправки.'],
 uk:['Відмітку буде збережено на телефоні.','Відмітку збережено на телефоні. Після відновлення зв’язку відкрий це саме вікно.','Відмітку доставлено в Timeax.','Не вдалося зберегти в телефоні. Перевір доступ або повідом керівника.','Попередня відмітка очікує надсилання.'],
 en:['The mark will be saved on this phone.','Saved on this phone. Reopen this same window when the connection returns.','Mark delivered to Timeax.','Could not save on this phone. Check access or contact your supervisor.','An earlier mark is awaiting sync.'],
};
for(const [lang,values] of Object.entries(offlineCopy))for(const [i,key] of ['offline-choice','offline-saved','offline-submitted','offline-unavailable','offline-unresolved'].entries())copy[lang][key]=values[i];


const offlineResultCopy={ru:['Отметка сохранена, но требует уточнения. Сообщи руководителю.','Отметка уже записана в Timeax.'],pl:['Odbicie zachowane, wymaga wyjaśnienia. Powiadom przełożonego.','Odbicie jest już zapisane w Timeax.'],uk:['Відмітку збережено, але потрібно уточнення. Повідом керівника.','Відмітка вже записана в Timeax.'],en:['Mark retained but needs clarification. Contact your supervisor.','The mark has already been saved in Timeax.']};
for(const [lang,v] of Object.entries(offlineResultCopy)){copy[lang]['offline-review-needed']=v[0];copy[lang]['offline-already-recorded']=v[1];}
const acceptedCopy={pl:'Zapis potwierdzony. Przygotowujemy zapis lokalny…',ru:'Отметка принята. Подготавливаем офлайн-режим…',uk:'Відмітку прийнято. Готуємо офлайн-режим…',en:'Record confirmed. Preparing offline mode…'};
for(const [lang,message] of Object.entries(acceptedCopy))copy[lang].accepted=message;
const helpCopy={
 "pl": "Jak działa NFC? Zbliżenie nie uruchamia płatności.",
 "ru": "Как работает NFC? Касание не списывает деньги.",
 "uk": "Як працює NFC? Дотик не списує гроші.",
 "en": "How does NFC work? Tapping does not trigger a payment."
};
const languageKey='timeax-language';
const langNames={pl:'Język',ru:'Язык',uk:'Мова',en:'Language'};
const normalizeLanguage=value=>{
 const code=typeof value==='string'?value.trim().toLowerCase().split('-')[0]:'';
 return Object.hasOwn(copy,code)?code:undefined;
};
export function resolveNfcLanguage(storage,browser){
 let saved;
 try{saved=storage?.getItem(languageKey)}catch{/* Access may be blocked. */}
 return normalizeLanguage(saved)??normalizeLanguage(browser?.language)??
  Array.from(browser?.languages??[]).map(normalizeLanguage).find(Boolean)??'pl';
}

export function parseTagEntry(fragment){
 const m=/^#tap=([a-f0-9]{32}\.[a-f0-9]{32}\.[a-f0-9]{16})$/i.exec(fragment);
 return m?.[1]??null;
}
const isOffer=x=>x&&(x.action==='start'||x.action==='end')&&typeof x.offer==='string'&&
 /^[A-Za-z0-9_-]{43}$/.test(x.offer)&&Number.isSafeInteger(x.expiresInMs)&&x.expiresInMs>0&&x.expiresInMs<=10000;
// Do not try to close a normal browsing tab or an installed app.
export const mayCloseNewNfcTab=({openedWithTap,historyLength,standalone})=>
 openedWithTap===true&&historyLength===1&&standalone===false;
export function setupNfcPanel(){
 const $=id=>document.getElementById(id);
 const status=$('status'),button=$('record'),login=$('login');
 const openedWithTap=parseTagEntry(location.hash)!==null;
 const languagePicker=$('language');
 let storage;
 try{storage=globalThis.localStorage}catch{/* Access may be blocked. */}
 let lang=resolveNfcLanguage(storage,navigator),c=copy[lang],statusKey='locked';
 let saved=false,closeTimer;
 let offer,timer,deadline,busy=false,pending,controller,offlineOffer,offlineClient;
 const offlineEnabled=document.documentElement.dataset?.offlineNfc==='ready';
 // A fresh online scan must not wait for optional offline-module startup.
 // Retain full pending-queue checks on previously prepared phones.
 const hasOfflineState=()=>{try{return !!(storage?.getItem('timeax-nfc-offline-lease-v1')||storage?.getItem('timeax-nfc-offline-has-queue-v1'))}catch{return true}};
 function syncWhenIdle(){if(!(controller&&busy)&&!offer&&!location.hash&&!document.hidden)void offlineClient?.synchronize()}
 const offlineStart=offlineEnabled?$('offline-start'):null,offlineEnd=offlineEnabled?$('offline-end'):null;
 const offlineModule=offlineEnabled?import('/nfc/stationary-clock/offline-client.mjs').then(m=>{
  const client=m.createOfflineNfcClient({storage,indexedDB:globalThis.indexedDB,navigator,fetch:globalThis.fetch.bind(globalThis),onSynced:r=>{if(r?.manualReview&&statusKey==='offline-saved'&&!offlineOffer)note('offline-review-needed');else if(r?.delivered===r?.alreadyRecorded&&r.remaining===0&&statusKey==='offline-saved'&&!offlineOffer)note('offline-already-recorded');else if(r?.delivered&&r.remaining===0&&statusKey==='offline-saved'&&!offlineOffer)note('offline-submitted')}});
  offlineClient=client;syncWhenIdle();return client;
 }).catch(()=>null):null;
 if(offlineEnabled)for(const event of ['online','focus','pageshow'])window.addEventListener(event,syncWhenIdle);
 const note=key=>{statusKey=key;status.textContent=key==='complete'?'':c[key];status.setAttribute('aria-busy',String(key==='check'||key==='saving'||key==='accepted'));};
 function renderLanguage(){
  c=copy[lang];
  document.documentElement.lang=lang;
  document.title='Timeax · '+c.heading;
  $('heading').textContent=c.heading;
  login.textContent=c.login;$('cabinet').textContent=c.cabinet;
  const help=$('nfc-help');if(help)help.textContent=helpCopy[lang];
  languagePicker.value=lang;languagePicker.setAttribute('aria-label',langNames[lang]);
  button.textContent=offer?c[offer.action]:c.confirm;
  if(offlineStart&&offlineEnd){offlineStart.textContent=c.start;offlineEnd.textContent=c.end}
  note(statusKey);
 }
 languagePicker.addEventListener('change',()=>{
  const selected=normalizeLanguage(languagePicker.value);
  if(!selected)return;
  lang=selected;
  try{storage?.setItem(languageKey,lang)}catch{/* Keep the current selection even without storage. */}
  renderLanguage();
 });
 window.addEventListener('storage',e=>{
  if(e.key!==languageKey&&e.key!==null)return;
  lang=resolveNfcLanguage(storage,navigator);renderLanguage();
 });
 renderLanguage();
 function cancelClose(){clearTimeout(closeTimer);closeTimer=undefined;}
 function resetClose(){cancelClose();saved=false;}
 const canLeave=()=>saved&&!document.hidden&&!location.hash&&!window.closed;
 function returnToCabinet(){
  if(!canLeave())return;
  saved=false;
  // Replace rather than open another tab or leave a stale NFC page behind.
  location.replace('/app');
 }
 function closeScanTab(){
  if(!canLeave())return;
  const standalone=navigator.standalone===true||window.matchMedia('(display-mode: standalone)').matches;
  if(mayCloseNewNfcTab({openedWithTap,historyLength:history.length,standalone})){
   try{window.close();}catch{/* The browser controls whether the tab may close. */}
   if(!window.closed)closeTimer=setTimeout(returnToCabinet,150);
  }else returnToCabinet();
 }
 function finishScan(){
  cancelClose();
  if(canLeave())closeTimer=setTimeout(closeScanTab,180);
 }
 function clear({abort=true}={}){
  offer=null;offlineOffer=null;deadline=0;button.disabled=true;button.hidden=true;button.textContent=c.confirm;
  if(offlineStart&&offlineEnd){offlineStart.hidden=true;offlineEnd.hidden=true}
  clearTimeout(timer);
  if(abort)controller?.abort();
 }
 function away(){
  cancelClose();
  if(!offer&&!offlineOffer&&!busy&&!pending)return;
  clear({abort:!pending});
  note(pending?'unknown':'retap');
 }
 window.addEventListener('pagehide',away);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)away();else if(offlineEnabled)syncWhenIdle()});
 async function showOffline(tap,observedAt,reason='offline-choice'){
  if(!offlineClient?.isReady()||!offlineStart||!offlineEnd||document.hidden)return false;
  const activeController=controller,action=await offlineClient.nextAction(tap);
  if(!action||document.hidden||controller!==activeController)return false;
  offer=null;offlineOffer={tap,observedAt,action};button.disabled=true;button.hidden=true;offlineStart.hidden=action!=='start';offlineEnd.hidden=action!=='end';offlineStart.disabled=action!=='start';offlineEnd.disabled=action!=='end';note(reason);return true;
 }
 async function localSave(item,action,strict=false){
  const result=await offlineClient?.save(item.tap,action,item.observedAt,strict);
  if(['pending','already-pending','already-sent'].includes(result?.state)){note(result.state==='already-sent'?'offline-submitted':'offline-saved');void offlineClient.synchronize().then(r=>{if(r?.remaining>0&&!r.manualReview)void offlineClient.synchronize()});return true;}
  note(result?.state==='action-changed'?'retap':'offline-unavailable');return false;
 }
 async function chooseOffline(action){if(busy||pending||!offlineOffer||offlineOffer.action!==action||document.hidden)return;const item=offlineOffer;busy=true;pending=true;clear();note('saving');try{await localSave(item,action,true)}finally{pending=false;busy=false}}
 if(offlineStart&&offlineEnd){offlineStart.addEventListener('click',()=>void chooseOffline('start'));offlineEnd.addEventListener('click',()=>void chooseOffline('end'));}
 async function api(endpoint,value,signal){
  const res=await fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
   headers:{'Content-Type':'application/json','Accept':'application/json'},
   body:JSON.stringify(value),signal});
  return {status:res.status,value:await res.json()};
 }
 button.addEventListener('click',async()=>{
  if(button.disabled||busy||!offer||document.hidden||performance.now()>=deadline){clear();return;}
  const item=offer;
  busy=true;pending=true;clear();
  note('saving');
  try{
   const expected=item.action==='start'?'started':'ended';
   const r=await api('/api/nfc/stationary-clock/record',{offer:item.offer,action:item.action},AbortSignal.timeout(10000));
   if(r.status===200&&r.value?.state===expected){
    // The action is confirmed by the server, not by optional local setup.
    // Show that immediately, but preserve durable local phase recording before leaving.
    note('accepted');const client=offlineClient??await offlineModule;
    if(client&&item.tap)await client.noteOnline(item.tap,item.action,item.observedAt,r.value.offlineLease);
    note('complete');saved=true;finishScan();
   }else if(item.action==='start'&&r.status===409&&r.value?.error==='shift-already-recorded')note('overlap');
   else note('unknown');
  }catch{if(offlineClient?.isReady()&&item.tap)await localSave(item,item.action);else note('unknown')}
  finally{pending=false;busy=false;}
 });
 button.textContent=c.confirm;button.hidden=true;
 note('locked');
 async function consumeTap(){
  // Returning from NFC may navigate the already open tab to a new fragment.
  // Never authorize while hidden or queue a second action during a save.
  if(!location.hash||document.hidden)return;
  const observedAt=Date.now();
  let tap=parseTagEntry(location.hash);
  try{history.replaceState(null,'',location.pathname)}catch{tap=null;}
  if(pending)return;
  resetClose();
  clear();
  if(!tap){note('retap');return;}
  const claim=new AbortController();
  controller=claim;
  busy=true;
  let timeout;
  note('check');
  try{
   if(offlineModule&&(navigator.onLine===false||hasOfflineState())){const client=await offlineModule;if(claim.signal.aborted||controller!==claim||document.hidden)return;
    if(client){
     if(navigator.onLine===false){if(await showOffline(tap,observedAt))return;note('offline-unavailable');return;}
     // Preserve capture and ordering on this phone while older marks flush.
     // An expired lease must refresh before accepting a new offline capture.
     if(await client.pending()){
      const syncing=client.synchronize();const verified=await client.verifyPendingOwner();
      if(claim.signal.aborted||controller!==claim||document.hidden)return;
      if(verified&&await client.pending()&&client.isReady()&&await showOffline(tap,observedAt,'offline-unresolved'))return;
      await syncing;if(claim.signal.aborted||controller!==claim||document.hidden)return;
      if(await client.pending()){if(!verified&&navigator.onLine!==false){note('offline-unavailable');return;}if(await showOffline(tap,observedAt,'offline-unresolved'))return;note('offline-unavailable');return;}
     }
    }
   }
   timeout=setTimeout(()=>claim.abort(),8000);const r=await api('/api/nfc/stationary-clock/claim',{tagEntry:tap},claim.signal);
   if(claim.signal.aborted||controller!==claim||document.hidden)return;
   if(r.status===401){login.hidden=false;note('signin');return;}
   login.hidden=true;
   if(r.value?.error==='not-enabled'){note('off');return;}
   if(r.status===409&&r.value?.error==='offline-review-required'){if(!await showOffline(tap,observedAt,'offline-unresolved'))note('offline-unresolved');return;}
   if(r.status===503&&await showOffline(tap,observedAt))return;
   if(r.status!==200||!isOffer(r.value)){note('retap');return;}
   offer={...r.value,tap,observedAt};deadline=performance.now()+offer.expiresInMs;
   button.textContent=c[offer.action];button.hidden=false;button.disabled=false;
   note('ready');
   timer=setTimeout(()=>{clear();note('retap');},offer.expiresInMs);
  }catch{if(controller===claim&&!document.hidden){if(!await showOffline(tap,observedAt))note('retap')}}
  finally{
   clearTimeout(timeout);
   if(controller===claim){controller=null;busy=false;syncWhenIdle();}
  }
 }
 window.addEventListener('hashchange',()=>void consumeTap());
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(location.hash)void consumeTap();else finishScan();}});
 void consumeTap();
}
if(typeof document!=='undefined')setupNfcPanel();
