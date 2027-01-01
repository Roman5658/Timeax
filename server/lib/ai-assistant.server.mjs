// AI assistant for the Timeax cabinet.
//
// Design rules (owner decisions, 2027-01-01):
// - The model understands the person and phrases answers; it never invents
//   numbers. Hours, payslip state and money come from existing Timeax
//   operations and the deterministic calculator below.
// - Tools are read-only in this step and run through the same internal
//   handlers as the buttons, so authorization is identical to the UI.
// - The provider key lives only in server env (TIMEAX_GEMINI_API_KEY,
//   GEMINI_API_KEY accepted as fallback). Without a key the assistant
//   still answers the core scenarios deterministically and says plainly
//   that AI is not configured yet.
// - Sending messages / changing data is never automatic: the assistant
//   prepares a draft and a navigation action, the human confirms.
import {readBody} from './session-router.mjs';

export const ASSISTANT_PATH='/api/timeax/assistant';
export const ASSISTANT_REPORT_PATH='/api/timeax/assistant/report';
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const SECTIONS=new Set(['home','setup','workers','timecards','factory-timecards','schedule','messages','notifications','payslips','accountants','subscription','settings','teams','own-workers','timesheets','absence','templates']);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{
 'Content-Type':'application/json','Cache-Control':'private, no-store','Vary':'Cookie'}});

// Compact capability map, written from the real cabinet menus and routes.
// Keep in sync when sections change; the model must not promise features
// that are not listed here.
export const CAPABILITY_MAP=[
 'Timeax cabinet sections by role:',
 '- agency_admin (agency): home (overview), setup (productions/factories), workers (directory, invites, joins), timecards (timekeeping, month timesheets, archive), schedule (plans), messages, notifications (inbox, missing NFC ends), factory-timecards (factory hours), payslips (payroll drafts with rates/deductions, issue payslips to workers), accountants, subscription, settings.',
 '- worker (agency): home (own calendar and hours), timecards (own shifts/history), schedule, messages, notifications, payslips (own issued payslips), absence (report absence to agency/foreman), personal pay estimate.',
 '- factory_admin: home, setup (agencies), workers, own-workers (own staff hours/pays/NFC), teams (leaders), notifications, subscription, settings.',
 '- team_leader (foreman): home, workers, factory-timecards (attendance sheet, review), schedule, messages, notifications, timesheets (monthly, send to agency).',
 '- worker (factory): home, own-workers (own shifts), schedule, messages, notifications, absence.',
 'Payslip flow for agency: check/save the month timesheet (timecards), then payslips section: drafts carry rates and deductions, calculate, then issue — issued payslips appear in the worker cabinet. There is no e-mail sending of payslips; delivery is the worker cabinet.',
 'Absence flow for worker: absence section or messages; the notice goes to the agency/foreman routing configured by the agency.',
 'Not in Timeax: booking transport, loans/advances requests, document OCR, chat with people outside the workspace.',
].join('\n');

// Deterministic pay calculator. The model never does arithmetic.
// basis 'net': rate is take-home per hour; 'gross': rate is before
// deductions, and without known deductions we can only state the gross
// total and say the net depends on contract/deductions.
export function calculatePay({minutes,rateCents,basis,deductionCents=0}){
 if(!Number.isSafeInteger(minutes)||minutes<0||minutes>527040)return null;
 if(!Number.isSafeInteger(rateCents)||rateCents<1||rateCents>1000000)return null;
 if(!['net','gross'].includes(basis))return null;
 if(!Number.isSafeInteger(deductionCents)||deductionCents<0)return null;
 const total=Math.floor((minutes*rateCents+30)/60);
 if(basis==='net')return {minutes,rateCents,basis,netCents:total,grossCents:null,deductionCents:0};
 const net=total-deductionCents;
 if(net<0)return null;
 return {minutes,rateCents,basis,grossCents:total,netCents:deductionCents>0?net:null,deductionCents};
}

const money=cents=>cents===null||cents===undefined?null:(cents/100).toFixed(2).replace('.',',')+' zł';
const hoursLabel=minutes=>Math.floor(minutes/60)+' h '+String(minutes%60).padStart(2,'0')+' min';

// Intent routing is deterministic so core scenarios work even without a
// model key and numbers always come from tools. Keywords cover pl/ru/uk
// and common mishearings from voice input.
const INTENTS=[
 ['loading',/не загрузил|не загружают|часть данных|прочерк|вместо часов|пуст.*вместо|nie wczyta|nie ładuj|część danych|kreski zamiast|puste zamiast|не завантажил|частина даних|прочерки|гальмує|тормоз|лагает|завис|медленно|wolno|błąd ładowania|ошибк.*загруз/i],
 ['payslips',/расч[её]тн|расветн|payslip|paski|odcinki|wypłat|зарплатн.*лист|розрахунков|квитанц/i],
 ['salary',/рассчитай|посчитай|зарплат|сколько.*заработа|policz|oblicz|wynagrodzen|зарплат|скільки.*зароб/i],
 ['hours',/час|godzin|годин|hours|смен|zmian|змін/i],
 ['cabinet',/кабинет|gabinet|кабінет|не открыва|nie otwiera|не відкрива/i],
 ['absence',/не выйду|не приду|отсутств|сообщ.*агенц|сообщ.*бригадир|nie przyjdę|nieobecno|відсутн|не вийду/i],
 ['diagnostics',/тормоз|ошибк|медленно|лагает|błąd|wolno|помилк|гальму/i],
];
export function detectIntent(message){
 for(const [name,pattern] of INTENTS)if(pattern.test(message))return name;
 return 'help';
}
export function parseRate(message){
 const m=String(message).match(/(\d{1,4})(?:[.,](\d{1,2}))?\s*(zł|zl|злот|в час|за час|na godzin|godzinow|per hour|\/h)/i)
  ??String(message).match(/(?:зарабатываю|zarabiam|заробляю|ставка|stawka)\s*(\d{1,4})(?:[.,](\d{1,2}))?/i);
 if(!m)return null;
 const cents=Number(m[1])*100+Number((m[2]??'').padEnd(2,'0'));
 return cents>0?cents:null;
}
export function parseBasis(message){
 if(/\bnetto\b|нетто|на руки|чистыми|na rękę/i.test(message))return 'net';
 if(/\bbrutto\b|брутто|до вычетов/i.test(message))return 'gross';
 return null;
}
export function parseMonth(message,now=new Date()){
 const m=String(message).match(/\b(20\d{2})-(0[1-9]|1[0-2])\b/);
 if(m)return m[1]+'-'+m[2];
 const months={январ:1,феврал:2,март:3,апрел:4,мая:5,май:5,июн:6,июл:7,август:8,сентябр:9,октябр:10,ноябр:11,декабр:12,
  stycz:1,lut:2,marz:3,kwiec:4,maj:5,czerw:6,lip:7,sierp:8,wrześ:9,paździer:10,listopad:11,grudzień:12,grudn:12,
  січен:1,лют:2,берез:3,квіт:4,трав:5,черв:6,липн:7,серп:8,верес:9,жовт:10,листопад:11,груд:12};
 const lower=String(message).toLowerCase();
 for(const [stem,num] of Object.entries(months))if(lower.includes(stem)){
  const year=now.getFullYear(),month=num;
  const y=month>now.getMonth()+1?year-1:year;
  return y+'-'+String(month).padStart(2,'0');
 }
 if(/прошл|poprzedn|минул/i.test(message)){
  const d=new Date(Date.UTC(now.getFullYear(),now.getMonth()-1,1));
  return d.toISOString().slice(0,7);
 }
 return now.toISOString().slice(0,7);
}

function sanitizeDiagnostics(value){
 if(!Array.isArray(value))return [];
 return value.slice(0,20).flatMap(item=>{
  if(!item||typeof item!=='object')return [];
  const kind=['error','slow','info'].includes(item.kind)?item.kind:'info';
  const label=typeof item.label==='string'?item.label.replace(/[^\p{L}\p{N} .:_/-]/gu,'').slice(0,80):'';
  const ms=Number.isFinite(item.ms)?Math.min(600000,Math.max(0,Math.round(item.ms))):null;
  const at=typeof item.at==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(item.at)?item.at.slice(0,30):null;
  return label?[{kind,label,ms,at}]:[];
 });
}

// Provider abstraction: one place to swap Gemini for another model.
// Returns text or throws {code:'rate-limited'|'provider-error'|'timeout'}.
export function createGeminiProvider({apiKey,model='gemini-3.5-flash-lite',fetchImpl=globalThis.fetch,timeoutMs=20000}={}){
 if(!apiKey)return null;
 return {
  name:'gemini',model,
  async complete({system,messages}){
   const controller=new AbortController();
   const timer=setTimeout(()=>controller.abort(),timeoutMs);
   try{
    const response=await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',{
     method:'POST',signal:controller.signal,
     headers:{'Content-Type':'application/json','x-goog-api-key':apiKey},
     body:JSON.stringify({
      systemInstruction:{parts:[{text:system}]},
      contents:messages.map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.text}]})),
      generationConfig:{temperature:0.3,maxOutputTokens:700},
     })});
    if(response.status===429)throw Object.assign(Error('rate-limited'),{code:'rate-limited'});
    if(!response.ok)throw Object.assign(Error('provider-error'),{code:'provider-error',status:response.status});
    const data=await response.json().catch(()=>null);
    const text=data?.candidates?.[0]?.content?.parts?.map(p=>p.text??'').join('').trim();
    if(!text)throw Object.assign(Error('provider-error'),{code:'provider-error'});
    return text;
   }catch(error){
    if(error?.name==='AbortError')throw Object.assign(Error('timeout'),{code:'timeout'});
    throw error;
   }finally{clearTimeout(timer)}
  },
 };
}

const TEXT={
 ru:{
  notConfigured:'Отвечаю по встроенным сценариям Timeax.',
  rateLimited:'Сейчас отвечаю по встроенным сценариям Timeax.',
  hours:(month,minutes,shifts)=>'За '+month+' у вас записано '+hoursLabel(minutes)+' ('+shifts+' смен). Детали по дням — в разделе ваших смен.',
  hoursUnavailable:'Не удалось прочитать ваши часы сейчас. Откройте раздел смен — если там тоже пусто или ошибка, нажмите «Сообщить разработчику», я приложу диагностику.',
  askBasis:'Уточните: эта ставка netto (на руки) или brutto (до вычетов)? И за какой месяц считаем, если не текущий?',
  salaryNet:(month,minutes,rate,net)=>'Считаю по вашим часам из Timeax за '+month+': '+hoursLabel(minutes)+' × '+money(rate)+' netto = '+money(net)+' на руки. Это предварительный расчёт по ставке, без премий и вычетов.',
  salaryGross:(month,minutes,rate,gross)=>'Считаю по вашим часам из Timeax за '+month+': '+hoursLabel(minutes)+' × '+money(rate)+' brutto = '+money(gross)+' brutto. Сколько будет на руки, зависит от договора и вычетов — точная сумма будет в расчётном листке.',
  askRate:'Какая у вас ставка в час, и это netto или brutto? Часы я возьму сам из Timeax.',
  payslips:(ready,drafts,missing,published)=>'По расчётным листкам: источников часов '+ready+', черновиков '+drafts+', опубликовано '+published+'. '+(missing>0?'Не хватает расчёта у '+missing+' черновиков — откройте раздел расчётных листков, проверьте ставки и вычеты, сохраните, затем выпустите листки. Отправка — только после вашего подтверждения там.':'Черновики выглядят готовыми: откройте раздел расчётных листков, проверьте суммы и выпустите листки. Они появятся в кабинетах работников.'),
  payslipsDenied:'Раздел расчётных листков доступен агентству. Если вы работник, свои выпущенные листки вы найдёте в разделе «Расчётные листки» вашего кабинета.',
  cabinetOk:role=>'Ваша сессия и доступ к кабинету в порядке (роль: '+role+'). Если экран завис на загрузке, чаще всего сервер просыпался после паузы: подождите до минуты, приложение само повторит загрузку. Если повторяется — нажмите «Сообщить разработчику».',
  cabinetDenied:'Доступ к этому кабинету не подтвердился. Возможные причины: сессия истекла (войдите заново) или агентство ещё не подтвердило ваше подключение. Если вход не помогает — сообщите разработчику кнопкой ниже.',
  absence:'Подготовил путь: откройте раздел отсутствий, выберите сегодня и отправьте уведомление агентству/бригадиру. Я не отправляю сам — подтверждение за вами, чтобы случайно не сообщить не туда.',
  diagnostics:n=>n>0?'Вижу последние события загрузки: '+n+'. Могу приложить их к отчёту разработчику — нажмите «Сообщить разработчику», и Роман получит детали из логов сервера.':'Ошибок загрузки в этой вкладке я не вижу. Если приложение тормозило раньше, опишите, на каком экране, и нажмите «Сообщить разработчику».',
  loading:(detail)=>'Похоже, часть данных не догрузилась. '+detail+' Приложение само повторяет загрузку в фоне — подождите немного на этом экране, часы должны появиться без перезагрузки страницы. Если прочерки останутся, нажмите «Обновить раздел», а если и это не поможет — «Сообщить разработчику», я приложу диагностику.',
  reload:'Обновить раздел',loadingDetail:(n,e,slow)=>'В этой вкладке вижу событий загрузки: '+n+' (ошибок '+e+', медленных '+slow+').',loadingNone:'Ошибок загрузки в этой вкладке не вижу — возможно, данные уже догрузились или сбой был до открытия помощника.',
  help:'Я помощник Timeax. Могу: показать ваши часы за месяц, посчитать зарплату по ставке, проверить готовность расчётных листков, объяснить, почему не открылся кабинет, подсказать, как сообщить об отсутствии, и отправить разработчику отчёт об ошибках. Спросите своими словами или голосом.',
  open:'Открыть',report:'Сообщить разработчику',
  hoursDenied:'Сервер отказал в доступе к часам (403), поэтому цифру я сейчас не вижу и выдумывать не буду. Откройте раздел по кнопке ниже; если там тоже отказ — сообщите разработчику.',
  hoursTeam:(month,minutes,shifts,workers)=>'За '+month+' по кабинету записано '+hoursLabel(minutes)+' ('+shifts+' смен у '+workers+' работников). Детали — в разделе учёта времени.',
  openMonth:month=>'Открыть '+month,
  elsewhere:name=>'Ваши личные смены, похоже, лежат в другом вашем кабинете'+(name?' «'+name+'»':'')+'. Я работаю в рамках текущего кабинета и чужие часы сюда не подмешиваю — перейдите по кнопке ниже и спросите там, цифра будет точной.',
  zeroHereElsewhere:(month,name)=>'В этом кабинете за '+month+' ваших смен нет (это настоящий ноль здесь, не ошибка чтения). Но у вас есть другой кабинет работника'+(name?' «'+name+'»':'')+' — вероятно, смены там. Перейдите по кнопке ниже.',
  noOwnHours:'Своих смен работника я у вас не нашёл: в доступных кабинетах вы не работник, а часов команды для личного расчёта брать нельзя. Если смены лежат в другом кабинете работника, откройте его и спросите там, либо сообщите разработчику.',
 },
 pl:{
  notConfigured:'Odpowiadam według wbudowanych scenariuszy Timeax.',
  rateLimited:'Teraz odpowiadam według wbudowanych scenariuszy Timeax.',
  hours:(month,minutes,shifts)=>'Za '+month+' masz zapisane '+hoursLabel(minutes)+' ('+shifts+' zmian). Szczegóły znajdziesz w sekcji swoich zmian.',
  hoursUnavailable:'Nie udało się teraz odczytać godzin. Otwórz sekcję zmian — jeśli tam też jest błąd, użyj „Zgłoś do programisty”.',
  askBasis:'Doprecyzuj: stawka jest netto (na rękę) czy brutto? I za który miesiąc liczymy, jeśli nie bieżący?',
  salaryNet:(month,minutes,rate,net)=>'Liczę według Twoich godzin z Timeax za '+month+': '+hoursLabel(minutes)+' × '+money(rate)+' netto = '+money(net)+' na rękę. To wstępne wyliczenie według stawki.',
  salaryGross:(month,minutes,rate,gross)=>'Liczę według Twoich godzin z Timeax za '+month+': '+hoursLabel(minutes)+' × '+money(rate)+' brutto = '+money(gross)+' brutto. Kwota na rękę zależy od umowy i potrąceń.',
  askRate:'Jaka jest Twoja stawka godzinowa i czy to netto czy brutto? Godziny pobiorę sam z Timeax.',
  payslips:(ready,drafts,missing,published)=>'Paski wypłat: źródeł godzin '+ready+', szkiców '+drafts+', opublikowanych '+published+'. '+(missing>0?'Brakuje wyliczenia w '+missing+' szkicach — otwórz sekcję pasków, sprawdź stawki i potrącenia, zapisz i wydaj paski.':'Szkice wyglądają na gotowe: otwórz sekcję pasków, sprawdź kwoty i wydaj je pracownikom do ich gabinetów.'),
  payslipsDenied:'Sekcja pasków jest dla agencji. Pracownik znajdzie swoje paski w sekcji pasków swojego gabinetu.',
  cabinetOk:role=>'Sesja i dostęp do gabinetu są w porządku (rola: '+role+'). Jeśli ekran zatrzymał się na ładowaniu, serwer najpewniej budził się po przerwie: poczekaj do minuty, aplikacja sama ponowi ładowanie.',
  cabinetDenied:'Nie potwierdzono dostępu do tego gabinetu. Możliwe przyczyny: wygasła sesja (zaloguj się ponownie) albo agencja nie potwierdziła jeszcze połączenia.',
  absence:'Otwórz sekcję nieobecności, wybierz dziś i wyślij zgłoszenie do agencji/brygadzisty. Sam nie wysyłam — potwierdzenie należy do Ciebie.',
  diagnostics:n=>n>0?'Widzę ostatnie zdarzenia ładowania: '+n+'. Mogę dołączyć je do zgłoszenia do programisty.':'Nie widzę błędów ładowania w tej karcie. Opisz ekran i użyj „Zgłoś do programisty”.',
  loading:(detail)=>'Wygląda na to, że część danych się nie doczytała. '+detail+' Aplikacja sama ponawia ładowanie w tle — poczekaj chwilę na tym ekranie, godziny powinny pojawić się bez odświeżania strony. Jeśli kreski zostaną, użyj „Odśwież sekcję”, a jeśli to nie pomoże — „Zgłoś do programisty”.',
  reload:'Odśwież sekcję',loadingDetail:(n,e,slow)=>'W tej karcie widzę zdarzeń ładowania: '+n+' (błędów '+e+', wolnych '+slow+').',loadingNone:'Nie widzę błędów ładowania w tej karcie — dane mogły już się doczytać.',
  help:'Jestem asystentem Timeax. Mogę pokazać godziny za miesiąc, policzyć wynagrodzenie według stawki, sprawdzić gotowość pasków, wyjaśnić problem z gabinetem, podpowiedzieć zgłoszenie nieobecności i wysłać zgłoszenie błędów do programisty.',
  open:'Otwórz',report:'Zgłoś do programisty',
  hoursDenied:'Serwer odmówił dostępu do godzin (403), więc nie widzę teraz liczby i nie będę jej zgadywać. Otwórz sekcję przyciskiem poniżej; jeśli tam też jest odmowa — zgłoś do programisty.',
  hoursTeam:(month,minutes,shifts,workers)=>'Za '+month+' w gabinecie zapisano '+hoursLabel(minutes)+' ('+shifts+' zmian, '+workers+' pracowników). Szczegóły w sekcji ewidencji czasu.',
  openMonth:month=>'Otwórz '+month,
  elsewhere:name=>'Twoje osobiste zmiany są chyba w innym Twoim gabinecie'+(name?' „'+name+'”':'')+'. Pracuję w ramach bieżącego gabinetu i nie mieszam godzin z innych — przejdź przyciskiem poniżej i zapytaj tam.',
  zeroHereElsewhere:(month,name)=>'W tym gabinecie za '+month+' nie masz zmian (to prawdziwe zero tutaj, nie błąd odczytu). Masz jednak inny gabinet pracownika'+(name?' „'+name+'”':'')+' — zmiany są prawdopodobnie tam.',
  noOwnHours:'Nie znalazłem Twoich zmian pracowniczych: w dostępnych gabinetach nie jesteś pracownikiem, a godzin zespołu nie wolno brać do osobistego wyliczenia.',
 },
 uk:{
  notConfigured:'Відповідаю за вбудованими сценаріями Timeax.',
  rateLimited:'Зараз відповідаю за вбудованими сценаріями Timeax.',
  hours:(month,minutes,shifts)=>'За '+month+' у вас записано '+hoursLabel(minutes)+' ('+shifts+' змін). Деталі — у розділі ваших змін.',
  hoursUnavailable:'Не вдалося прочитати ваші години зараз. Відкрийте розділ змін; якщо там теж помилка — натисніть «Повідомити розробника».',
  askBasis:'Уточніть: ставка netto (на руки) чи brutto (до вирахувань)? І за який місяць рахуємо?',
  salaryNet:(month,minutes,rate,net)=>'Рахую за вашими годинами з Timeax за '+month+': '+hoursLabel(minutes)+' × '+money(rate)+' netto = '+money(net)+' на руки. Це попередній розрахунок за ставкою.',
  salaryGross:(month,minutes,rate,gross)=>'Рахую за вашими годинами з Timeax за '+month+': '+hoursLabel(minutes)+' × '+money(rate)+' brutto = '+money(gross)+' brutto. Сума на руки залежить від договору і вирахувань.',
  askRate:'Яка у вас ставка за годину, netto чи brutto? Години я візьму сам із Timeax.',
  payslips:(ready,drafts,missing,published)=>'Розрахункові листки: джерел годин '+ready+', чернеток '+drafts+', опубліковано '+published+'. '+(missing>0?'Не вистачає розрахунку у '+missing+' чернетках — відкрийте розділ листків, перевірте ставки і вирахування, збережіть і випустіть листки.':'Чернетки виглядають готовими: відкрийте розділ листків, перевірте суми і випустіть їх працівникам.'),
  payslipsDenied:'Розділ розрахункових листків доступний агентству. Працівник знайде свої листки у своєму кабінеті.',
  cabinetOk:role=>'Сесія і доступ до кабінету в порядку (роль: '+role+'). Якщо екран завис на завантаженні, сервер, найімовірніше, прокидався після паузи: зачекайте до хвилини, застосунок сам повторить завантаження.',
  cabinetDenied:'Доступ до цього кабінету не підтвердився. Можливі причини: сесія закінчилася або агентство ще не підтвердило підключення.',
  absence:'Відкрийте розділ відсутностей, оберіть сьогодні і надішліть повідомлення агентству/бригадиру. Сам я не надсилаю — підтвердження за вами.',
  diagnostics:n=>n>0?'Бачу останні події завантаження: '+n+'. Можу додати їх до звіту розробнику.':'Помилок завантаження в цій вкладці не бачу. Опишіть екран і натисніть «Повідомити розробника».',
  loading:(detail)=>'Схоже, частина даних не довантажилася. '+detail+' Застосунок сам повторює завантаження у фоні — зачекайте трохи на цьому екрані, години мають з’явитися без перезавантаження сторінки. Якщо прочерки залишаться, натисніть «Оновити розділ», а якщо не допоможе — «Повідомити розробника».',
  reload:'Оновити розділ',loadingDetail:(n,e,slow)=>'У цій вкладці бачу подій завантаження: '+n+' (помилок '+e+', повільних '+slow+').',loadingNone:'Помилок завантаження в цій вкладці не бачу — дані могли вже довантажитися.',
  help:'Я помічник Timeax. Можу показати години за місяць, порахувати зарплату за ставкою, перевірити готовність розрахункових листків, пояснити проблему з кабінетом, підказати про відсутність і надіслати звіт про помилки розробнику.',
  open:'Відкрити',report:'Повідомити розробника',
  hoursDenied:'Сервер відмовив у доступі до годин (403), тож цифри зараз не бачу і вигадувати не буду. Відкрийте розділ кнопкою нижче; якщо там теж відмова — повідомте розробника.',
  hoursTeam:(month,minutes,shifts,workers)=>'За '+month+' по кабінету записано '+hoursLabel(minutes)+' ('+shifts+' змін у '+workers+' працівників). Деталі — у розділі обліку часу.',
  openMonth:month=>'Відкрити '+month,
  elsewhere:name=>'Ваші особисті зміни, схоже, лежать в іншому вашому кабінеті'+(name?' «'+name+'»':'')+'. Я працюю в межах поточного кабінету і чужі години сюди не підмішую — перейдіть кнопкою нижче і запитайте там.',
  zeroHereElsewhere:(month,name)=>'У цьому кабінеті за '+month+' ваших змін немає (це справжній нуль тут, не помилка читання). Але у вас є інший кабінет працівника'+(name?' «'+name+'»':'')+' — імовірно, зміни там.',
  noOwnHours:'Своїх змін працівника я у вас не знайшов: у доступних кабінетах ви не працівник, а години команди для особистого розрахунку брати не можна.',
 },
};
const langOf=value=>['pl','ru','uk'].includes(value)?value:'pl';
// The panel renders plain text; model markdown must never show raw marks.
export function stripMarkdown(text){
 return String(text??'')
  .replace(/\[([^\]]+)\]\([^)]*\)/g,'$1')
  .replace(/\*\*([^*]+)\*\*/g,'$1').replace(/__([^_]+)__/g,'$1')
  .replace(/\*([^*\n]+)\*/g,'$1').replace(/`([^`]+)`/g,'$1')
  .replace(/^#{1,6}\s+/gm,'').replace(/^\s*[-*]\s+/gm,'• ')
  .replace(/\*\*/g,'').trim();
}
const warsawMonth=(nowMs)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit'}).format(new Date(nowMs));

export function createAssistantHandler({origin,resolveSession,callInternal,env=process.env,fetchImpl=globalThis.fetch,now=Date.now,provider,reportSink}={}){
 const rawKey=env.TIMEAX_GEMINI_API_KEY||env.GEMINI_API_KEY;
 const apiKey=typeof rawKey==='string'?rawKey.trim().replace(/^["']|["']$/g,''):rawKey;
 console.info('[timeax-assistant] aiConfigured='+Boolean(apiKey)+' model='+(env.TIMEAX_GEMINI_MODEL||'gemini-3.5-flash-lite'));
 const model=provider??createGeminiProvider({apiKey,model:env.TIMEAX_GEMINI_MODEL||'gemini-3.5-flash-lite',fetchImpl});
 const sink=reportSink??(entry=>console.info('[timeax-assistant-report] '+JSON.stringify(entry)));
 // Per-user budget protects the free provider quota from one noisy tab.
 const budget=new Map();
 const admit=subject=>{
  const t=now(),windowStart=t-10*60_000;
  const hits=(budget.get(subject)??[]).filter(x=>x>windowStart);
  if(hits.length>=20)return false;
  hits.push(t);budget.set(subject,hits);
  if(budget.size>5000)for(const [key,value] of budget)if(!value.some(x=>x>windowStart))budget.delete(key);
  return true;
 };
 async function internal(request,path,body){
  if(typeof callInternal!=='function')return null;
  try{
   const response=await callInternal(request,path,body);
   if(!response||response.status!==200)return {status:response?.status??503,value:null};
   return {status:200,value:await response.json().catch(()=>null)};
  }catch{return {status:503,value:null}}
 }
 async function runTools(request,{intent,message,organizationId,language,diagnostics=[],context={}}){
  const t=TEXT[language],actions=[],facts={context:{role:context.role??null,kind:context.kind??null,
   section:context.section??null,currentMonth:context.currentMonth??null,accessStatus:context.accessStatus??null}};
  const nav=(section,label,month,org)=>actions.push({type:'navigate',section,organizationId:org??organizationId,
   ...(month?{month}:{}),label:label??(month?t.openMonth(month):t.open)});
  if(!organizationId||!UUID.test(organizationId)){
   return {text:t.help,actions,facts};
  }
  if(intent==='hours'||intent==='salary'){
   const month=parseMonth(message,new Date(now()));
   // The assistant works inside the current cabinet and role. Other
   // memberships are only used to point the user to the cabinet where
   // their personal shifts live; hours are never summed across cabinets.
   const directory=await internal(request,'/api/worker-enrollment/context');
   const memberships=(Array.isArray(directory?.value?.memberships)?directory.value.memberships:[])
    .filter(m=>UUID.test(m?.organizationId??'')&&UUID.test(m?.membershipId??'')
     &&['agency','factory'].includes(m.kind)&&typeof m.role==='string');
   const otherWorker=memberships.find(m=>m.role==='worker'&&m.membershipId!==context.membershipId);
   const elsewhere=()=>{
    if(otherWorker)nav(otherWorker.kind==='factory'?'own-workers':'home',null,month,otherWorker.organizationId);
    else nav(context.kind==='factory'?'own-workers':context.role==='worker'?'home':'timecards',null,month);
    return otherWorker?t.elsewhere(typeof otherWorker.name==='string'?otherWorker.name.slice(0,80):null):t.noOwnHours;
   };
   if(intent==='salary'&&context.role&&context.role!=='worker'){
    return {text:elsewhere(),actions,facts:{...facts,hours:{month,personal:false,
     otherWorkerCabinet:otherWorker?{kind:otherWorker.kind,name:otherWorker.name??null}:null}}};
   }
   const read=context.kind==='factory'
    ?await internal(request,'/api/factory-timecards/'+organizationId+'/own-staff-context',{month})
    :await internal(request,'/api/timecards/'+organizationId+'/context-live?month='+month);
   const shifts=Array.isArray(read?.value?.shifts)?read.value.shifts:[];
   const own=context.role==='worker'&&context.membershipId
    ?shifts.filter(x=>x.membershipId===context.membershipId):shifts;
   const minutes=context.role==='worker'&&read?.value?.monthTotals?.recorded!==undefined
    ?read.value.monthTotals.recorded:own.reduce((sum,x)=>sum+(x.data?.paidMinutes??0),0);
   const workers=new Set(own.map(x=>x.membershipId).filter(Boolean)).size;
   facts.hours={month,minutes,shifts:own.length,workers,role:context.role,kind:context.kind,
    available:read?.status===200,status:read?.status??null,
    otherWorkerCabinet:otherWorker?{kind:otherWorker.kind,name:otherWorker.name??null}:null};
   const section=context.kind==='factory'?'own-workers':context.role==='worker'?'home':'timecards';
   if(read?.status!==200){
    // A denial is not zero. If personal shifts may live elsewhere, say so
    // and anchor there instead of inventing a figure.
    const base=read?.status===403?t.hoursDenied:t.hoursUnavailable;
    if(otherWorker&&context.role==='worker'){nav(otherWorker.kind==='factory'?'own-workers':'home',null,month,otherWorker.organizationId);
     return {text:base+' '+t.elsewhere(typeof otherWorker.name==='string'?otherWorker.name.slice(0,80):null),actions,facts};}
    nav(section,null,month);
    return {text:base,actions,facts};
   }
   if(intent==='hours'){
    if(context.role==='worker'&&own.length===0&&otherWorker){
     nav(otherWorker.kind==='factory'?'own-workers':'home',null,month,otherWorker.organizationId);
     return {text:t.zeroHereElsewhere(month,typeof otherWorker.name==='string'?otherWorker.name.slice(0,80):null),actions,facts};
    }
    nav(section,null,month);
    return {text:context.role==='worker'?t.hours(month,minutes,own.length)
     :t.hoursTeam(month,minutes,own.length,workers),actions,facts};
   }
   const rate=parseRate(message),basis=parseBasis(message);
   if(!rate)return {text:t.askRate,actions,facts,quickReplies:['30 zł netto','30 zł brutto']};
   if(!basis)return {text:t.askBasis,actions,facts,quickReplies:['netto','brutto']};
   if(own.length===0&&otherWorker){
    nav(otherWorker.kind==='factory'?'own-workers':'home',null,month,otherWorker.organizationId);
    return {text:t.zeroHereElsewhere(month,typeof otherWorker.name==='string'?otherWorker.name.slice(0,80):null),actions,facts};
   }
   const calc=calculatePay({minutes,rateCents:rate,basis});
   facts.calculation=calc;
   nav(section,null,month);
   return {text:basis==='net'?t.salaryNet(month,minutes,rate,calc.netCents)
    :t.salaryGross(month,minutes,rate,calc.grossCents),actions,facts};
  }
  if(intent==='payslips'){
   const read=await internal(request,'/api/payslips/'+organizationId+'/context');
   if(read?.status!==200||!read.value)return {text:t.payslipsDenied,actions:[{type:'navigate',section:'payslips',organizationId,label:t.open}],facts};
   const sources=read.value.sources?.length??0,drafts=read.value.drafts??[],published=read.value.published?.length??0;
   const missing=drafts.filter(d=>!d.calculation).length;
   facts.payslips={sources,drafts:drafts.length,missingCalculation:missing,published,settingsEnabled:read.value.settings?.enabled??null};
   nav('timecards');nav('payslips');
   return {text:t.payslips(sources,drafts.length,missing,published),actions,facts};
  }
  if(intent==='cabinet'){
   facts.cabinet={accessStatus:context.accessStatus??null,role:context.role??null,kind:context.kind??null};
   nav('home');
   actions.push({type:'report',label:t.report});
   return {text:context.role?t.cabinetOk(context.role):t.cabinetDenied,actions,facts};
  }
  if(intent==='absence'){
   nav('absence');nav('messages');
   return {text:t.absence,actions,facts};
  }
  if(intent==='loading'||intent==='diagnostics'){
   const failed=diagnostics.filter(d=>d.kind==='error'),slow=diagnostics.filter(d=>d.kind==='slow');
   facts.diagnostics={errors:failed.length,slow:slow.length,
    labels:[...new Set(diagnostics.map(d=>d.label))].slice(0,5)};
   const detail=diagnostics.length?t.loadingDetail(diagnostics.length,failed.length,slow.length):t.loadingNone;
   actions.push({type:'reload',label:t.reload},{type:'report',label:t.report});
   return {text:t.loading(detail),actions,facts};
  }
  if(intent==='diagnostics-unused'){
   actions.push({type:'report',label:t.report});
   return {text:t.diagnostics(facts.diagnosticsCount??0),actions,facts};
  }
  return {text:t.help,actions,facts};
 }
 async function handleReport(request,session){
  const raw=await readBody(request,8192);
  let body;try{body=JSON.parse(raw)}catch{return reply(400,{error:'invalid'})}
  if(!body||typeof body!=='object'||Array.isArray(body))return reply(400,{error:'invalid'});
  const note=typeof body.note==='string'?body.note.slice(0,1000):'';
  const organizationId=UUID.test(body.organizationId??'')?body.organizationId:null;
  const section=SECTIONS.has(body.section)?body.section:null;
  // Developer report: structured server log line (Render Logs), no
  // external service, no message content beyond the user's own note.
  sink({at:new Date(now()).toISOString(),subject:session.subject,organizationId,section,note,
   diagnostics:sanitizeDiagnostics(body.diagnostics)});
  return reply(200,{ok:true});
 }
 return async function assistantHandler(request){
  const url=new URL(request.url);
  if(request.method!=='POST')return reply(405,{error:'not-allowed'});
  const session=await resolveSession(request).catch(()=>null);
  if(session?.state!=='verified'||!await session.isActive().catch(()=>false))return reply(401,{error:'login'});
  if(url.pathname===ASSISTANT_REPORT_PATH)return handleReport(request,session);
  if(url.pathname!==ASSISTANT_PATH)return reply(404,{error:'not-found'});
  if(!admit(session.subject))return reply(429,{error:'assistant-rate-limited'});
  const raw=await readBody(request,16384);
  let body;try{body=JSON.parse(raw)}catch{return reply(400,{error:'invalid'})}
  if(!body||typeof body!=='object'||Array.isArray(body))return reply(400,{error:'invalid'});
  const message=typeof body.message==='string'?body.message.trim().slice(0,2000):'';
  if(!message)return reply(400,{error:'invalid'});
  const language=langOf(body.language);
  const organizationId=UUID.test(body.organizationId??'')?body.organizationId:null;
  const section=SECTIONS.has(body.section)?body.section:'home';
  const history=Array.isArray(body.history)?body.history.slice(-8).flatMap(h=>
   h&&['user','assistant'].includes(h.role)&&typeof h.text==='string'&&h.text.trim()
    ?[{role:h.role,text:h.text.slice(0,2000)}]:[]):[];
  const diagnostics=sanitizeDiagnostics(body.diagnostics);
  let intent=detectIntent(message),toolMessage=message;
  if(intent==='help'&&(parseBasis(message)||parseRate(message))){
   const previous=[...history].reverse().find(h=>h.role==='user'&&['salary','hours'].includes(detectIntent(h.text)));
   if(previous){intent='salary';toolMessage=previous.text+' '+message;}
  }
  // Who is asking is known from the session's workspace access; the model
  // must never ask the user for a role the system already knows.
  let context={role:null,kind:null,membershipId:null,section,currentMonth:warsawMonth(now()),accessStatus:null};
  if(organizationId){
   const access=await internal(request,'/api/workspace-access/'+organizationId);
   context={...context,accessStatus:access?.status??null,
    role:access?.value?.membership?.role??null,kind:access?.value?.organization?.kind??null,
    membershipId:access?.value?.membership?.id??null};
  }
  const tool=await runTools(request,{intent,message:toolMessage,organizationId,language,diagnostics,context});
  tool.facts.diagnosticsCount=diagnostics.length;
  let text=tool.text,aiUsed=false,notice=null;
  if(model){
   const system=[
    'You are the built-in assistant of Timeax, workforce timekeeping for agencies, factories and workers.',
    'Answer in the user language ('+language+'), briefly and warmly, like a helpful colleague. The user may speak with slips or voice-recognition errors; infer intent.',
    'Never invent data, numbers, people, features or causes. Numbers only from TOOL_RESULT. Money was calculated by code; do not recalculate.',
    'The user role and cabinet kind are in TOOL_RESULT.context and are known facts: never ask who the user is or what their role is.',
    'Answer with the tool result first (the number), then one short next step. Ask a question only when TOOL_RESULT truly lacks the data and no tool can get it.',
    'Do not name a cause (NFC tags, assignments, settings, permissions) unless TOOL_RESULT states it. If a read was denied or unavailable, say exactly that.',
    'Plain text only: no markdown, no **, no headings, no bullet lists.',
    'If TOOL_RESULT says something is unavailable or denied, explain that honestly and give the next step.',
    'Important actions (sending, changing hours or money) always need human confirmation; you only prepare and guide.',
    CAPABILITY_MAP,
    'Current context: section='+section+', intent='+intent+', role='+(context.role??'unknown')+', cabinet='+(context.kind??'unknown')+', currentMonth='+context.currentMonth+'.',
    'TOOL_RESULT: '+JSON.stringify(tool.facts),
    'Deterministic draft answer (keep its facts, you may phrase it better): '+tool.text,
   ].join('\n');
   try{
    text=stripMarkdown(await model.complete({system,messages:[...history,{role:'user',text:message}]}))||tool.text;
    aiUsed=true;
   }catch(error){
    console.warn('[timeax-assistant] provider failed code='+(error?.code??'unknown')+' status='+(error?.status??'-'));
    notice=error?.code==='rate-limited'?TEXT[language].rateLimited:TEXT[language].notConfigured;
   }
  }else notice=TEXT[language].notConfigured;
  return reply(200,{text,actions:tool.actions,quickReplies:tool.quickReplies??[],aiUsed,
   ...(notice?{notice}:{})});
 };
}
