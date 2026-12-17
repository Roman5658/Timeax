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

const helpCopy={
 "pl": "Jak działa NFC? Zbliżenie nie uruchamia płatności.",
 "ru": "Как работает NFC? Касание не списывает деньги.",
 "uk": "Як працює NFC? Дотик не списує гроші.",
 "en": "How does NFC work? Tapping does not trigger a payment."
};
const breakCopy={
 pl:['Rozpocznij przerwę','Zakończ przerwę','Zakończ przerwę i zmianę','Przerwa rozpoczęta.','Przerwa zakończona.','Wybierz, co chcesz zapisać.'],
 ru:['Начать перерыв','Закончить перерыв','Закончить перерыв и смену','Начало перерыва записано.','Конец перерыва записан.','Выбери, что отметить.'],
 uk:['Почати перерву','Завершити перерву','Завершити перерву і зміну','Початок перерви записано.','Кінець перерви записано.','Вибери, що відмітити.'],
 en:['Start break','End break','End break and shift','Break started.','Break ended.','Choose what to record.'],
};
const breakChoice=a=>a==='break-start'||a==='break-end';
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
 /^[A-Za-z0-9_-]{43}$/.test(x.offer)&&Number.isSafeInteger(x.expiresInMs)&&x.expiresInMs>0&&x.expiresInMs<=10000&&(!Object.hasOwn(x,'alternative')||x.action==='end'&&breakChoice(x.alternative));
// Do not try to close a normal browsing tab or an installed app.
export const mayCloseNewNfcTab=({openedWithTap,historyLength,standalone})=>
 openedWithTap===true&&historyLength===1&&standalone===false;
export function setupNfcPanel(){
 const $=id=>document.getElementById(id);
 const status=$('status'),button=$('record'),breakButton=$('break-record'),login=$('login');
 const openedWithTap=parseTagEntry(location.hash)!==null;
 const languagePicker=$('language');
 let storage;
 try{storage=globalThis.localStorage}catch{/* Access may be blocked. */}
 let lang=resolveNfcLanguage(storage,navigator),c=copy[lang],statusKey='locked';
 let saved=false,closeTimer;
 let offer,timer,deadline,busy=false,pending,controller;
 const note=key=>{statusKey=key;status.textContent=key==='complete'?'':key==='break-started'?breakCopy[lang][3]:key==='break-ended'?breakCopy[lang][4]:key==='choose'?breakCopy[lang][5]:c[key];};
 function renderButtons(){
  button.textContent=offer?.alternative==='break-end'?breakCopy[lang][2]:offer?c[offer.action]:c.confirm;
  if(breakButton){
   breakButton.hidden=!offer?.alternative;
   breakButton.disabled=breakButton.hidden;
   breakButton.textContent=offer?.alternative?breakCopy[lang][offer.alternative==='break-start'?0:1]:'';
  }
 }
 function renderLanguage(){
  c=copy[lang];
  document.documentElement.lang=lang;
  document.title='Timeax · '+c.heading;
  $('heading').textContent=c.heading;
  login.textContent=c.login;$('cabinet').textContent=c.cabinet;
  const help=$('nfc-help');if(help)help.textContent=helpCopy[lang];
  languagePicker.value=lang;languagePicker.setAttribute('aria-label',langNames[lang]);
  renderButtons();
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
  offer=null;deadline=0;button.disabled=true;renderButtons();
  clearTimeout(timer);
  if(abort)controller?.abort();
 }
 function away(){
  cancelClose();
  if(!offer&&!busy&&!pending)return;
  clear({abort:!pending});
  note(pending?'unknown':'retap');
 }
 window.addEventListener('pagehide',away);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)away()});
 async function api(endpoint,value,signal){
  const res=await fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
   headers:{'Content-Type':'application/json','Accept':'application/json'},
   body:JSON.stringify(value),signal});
  return {status:res.status,value:await res.json()};
 }
 async function confirmAction(chosen){
  if(button.disabled||busy||!offer||document.hidden||performance.now()>=deadline){clear();return;}
  if(chosen===undefined||chosen!==offer.action&&chosen!==offer.alternative)return;
  const item={...offer,action:chosen};
  busy=true;pending=true;clear();
  note('saving');
  try{
   const expected=({start:'started',end:'ended','break-start':'break-started','break-end':'break-ended'})[item.action];
   const r=await api('/api/nfc/stationary-clock/record',{offer:item.offer,action:item.action},AbortSignal.timeout(10000));
   if(r.status===200&&r.value?.state===expected){
    if(breakChoice(item.action))note(expected);
    else{note('complete');saved=true;finishScan();}
   }else if(item.action==='start'&&r.status===409&&r.value?.error==='shift-already-recorded')note('overlap');
   else note('unknown');
  }catch{note('unknown')}
  finally{pending=false;busy=false;}
 }
 button.addEventListener('click',()=>confirmAction(offer?.action));
 breakButton?.addEventListener('click',()=>confirmAction(offer?.alternative));
 button.textContent=c.confirm;
 note('locked');
 async function consumeTap(){
  // Returning from NFC may navigate the already open tab to a new fragment.
  // Never authorize while hidden or queue a second action during a save.
  if(!location.hash||document.hidden)return;
  let tap=parseTagEntry(location.hash);
  try{history.replaceState(null,'',location.pathname)}catch{tap=null;}
  if(pending)return;
  resetClose();
  clear();
  if(!tap){note('retap');return;}
  const claim=new AbortController();
  controller=claim;
  busy=true;
  const timeout=setTimeout(()=>claim.abort(),8000);
  note('check');
  try{
   const r=await api('/api/nfc/stationary-clock/claim',{tagEntry:tap},claim.signal);
   if(claim.signal.aborted||controller!==claim||document.hidden)return;
   if(r.status===401){login.hidden=false;note('signin');return;}
   login.hidden=true;
   if(r.value?.error==='not-enabled'){note('off');return;}
   if(r.status!==200||!isOffer(r.value)){note('retap');return;}
   offer=r.value;deadline=performance.now()+offer.expiresInMs;
   renderButtons();button.disabled=false;
   note(offer.alternative?'choose':'ready');
   timer=setTimeout(()=>{clear();note('retap');},offer.expiresInMs);
  }catch{if(controller===claim&&!document.hidden)note('retap')}
  finally{
   clearTimeout(timeout);
   if(controller===claim){controller=null;busy=false;}
  }
 }
 window.addEventListener('hashchange',()=>void consumeTap());
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(location.hash)void consumeTap();else finishScan();}});
 void consumeTap();
}
if(typeof document!=='undefined')setupNfcPanel();
