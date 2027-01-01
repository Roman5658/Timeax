// Guided tour («help»): steps are built only from the real cabinet menu of
// the current role, with the real translated labels the user sees. The tour
// only highlights and explains; it never changes data.
export type TourLang='pl'|'ru'|'uk';
export type TourMenuItem={section:string;label:string;path:string};
export type TourStep={id:string;title:string;text:string;target:string;path?:string};

const HELP=/^(help|помощь|помогите|помоги|pomoc|pomocy|dopomoga|допомога|допоможіть|как пользоваться|как пользоваться приложением|объясни приложение|объясни как пользоваться|покажи приложение|обзор приложения|jak korzystać|jak działa aplikacja|wyjaśnij aplikację|pokaż aplikację|як користуватися|поясни застосунок|покажи застосунок)[\s!.?]*$/i;
export function isHelpRequest(text:string){return HELP.test(text.trim())}

export const TOUR_COPY={
 pl:{tour:'Tur',start:'Rozpocznij przegląd',intro:'Pokażę po kolei, co jest w Twoim panelu i jak to się łączy. Ekran się przyciemni, a ja podświetlę każdy dział.',
  skipStep:'Pomiń krok',close:'Zamknij',done:'Gotowe',open:'Otwórz dział',step:(a:number,b:number)=>`Krok ${a} z ${b}`,
  assistantTitle:'Asystent Timeax',absenceTitle:'Zgłoś nieobecność'},
 ru:{tour:'Тур',start:'Начать обзор',intro:'Покажу по шагам, что есть в вашем кабинете и как всё связано. Экран затемнится, а я подсвечу каждый раздел.',
  skipStep:'Пропустить шаг',close:'Закрыть',done:'Готово',open:'Открыть раздел',step:(a:number,b:number)=>`Шаг ${a} из ${b}`,
  assistantTitle:'Помощник Timeax',absenceTitle:'Сообщить об отсутствии'},
 uk:{tour:'Тур',start:'Почати огляд',intro:'Покажу по кроках, що є у вашому кабінеті і як усе пов’язано. Екран затемниться, а я підсвічу кожен розділ.',
  skipStep:'Пропустити крок',close:'Закрити',done:'Готово',open:'Відкрити розділ',step:(a:number,b:number)=>`Крок ${a} з ${b}`,
  assistantTitle:'Помічник Timeax',absenceTitle:'Повідомити про відсутність'},
} as const;

// Plain-language explanations per real menu section. Role variants where the
// same section means different work (home, timecards, workers).
const TEXT:Record<string,Partial<Record<TourLang,string>>>={
 home:{ru:'Главная вашего кабинета: календарь смен и отсутствий, записанные часы и предварительная сумма за месяц. Отсюда видно, что уже записано, а что ещё по графику.',
  pl:'Strona główna panelu: kalendarz zmian i nieobecności, zapisane godziny i wstępna kwota za miesiąc. Widać, co już zapisano, a co jest dopiero w grafiku.',
  uk:'Головна кабінету: календар змін і відсутностей, записані години та попередня сума за місяць. Видно, що вже записано, а що ще за графіком.'},
 'home:agency':{ru:'Обзор компании: площадки, работники и часы за месяц в одном месте. Отсюда переходят к учёту времени и расчётным листкам.',
  pl:'Przegląd firmy: zakłady, pracownicy i godziny za miesiąc w jednym miejscu. Stąd przechodzi się do ewidencji czasu i rozliczeń.',
  uk:'Огляд компанії: майданчики, працівники та години за місяць в одному місці. Звідси переходять до обліку часу й розрахункових листків.'},
 'home:leader':{ru:'Кабинет руководителя: ваша команда, смены на проверке и табели. Связка простая: график задаёт смены, вы проверяете часы, дальше они уходят в табель.',
  pl:'Panel brygadzisty: zespół, zmiany do sprawdzenia i karty czasu. Łańcuch jest prosty: grafik wyznacza zmiany, sprawdzasz godziny, potem trafiają do karty.',
  uk:'Кабінет керівника: ваша команда, зміни на перевірці й табелі. Ланцюжок простий: графік задає зміни, ви перевіряєте години, далі вони йдуть у табель.'},
 setup:{ru:'Производства и площадки, где работают ваши люди. Работник привязан к площадке, поэтому часы и график считаются по месту работы.',
  pl:'Zakłady i miejsca, gdzie pracują Twoi ludzie. Pracownik jest przypisany do zakładu, więc godziny i grafik liczą się według miejsca pracy.',
  uk:'Виробництва й майданчики, де працюють ваші люди. Працівник прив’язаний до майданчика, тому години й графік рахуються за місцем роботи.'},
 workers:{ru:'Все работники: приглашения, карточки и доступы. Отсюда человек попадает в график и учёт времени.',
  pl:'Wszyscy pracownicy: zaproszenia, karty i dostępy. Stąd osoba trafia do grafiku i ewidencji czasu.',
  uk:'Усі працівники: запрошення, картки й доступи. Звідси людина потрапляє в графік і облік часу.'},
 'own-workers':{ru:'Ваши смены и часы. Записанная смена попадает в календарь и дальше в расчёт за месяц.',
  pl:'Twoje zmiany i godziny. Zapisana zmiana trafia do kalendarza, a potem do rozliczenia miesiąca.',
  uk:'Ваші зміни й години. Записана зміна потрапляє в календар і далі в розрахунок за місяць.'},
 teams:{ru:'Команды и руководители площадок: кто за кого отвечает и кто проверяет смены.',
  pl:'Zespoły i brygadziści zakładów: kto za kogo odpowiada i kto sprawdza zmiany.',
  uk:'Команди й керівники майданчиків: хто за кого відповідає і хто перевіряє зміни.'},
 timecards:{ru:'Ваши записанные смены по дням. Если часы записаны неверно, здесь видно смену, а помощник поможет исправить или написать агентству.',
  pl:'Twoje zapisane zmiany dzień po dniu. Jeśli godziny są błędne, tu widać zmianę, a asystent pomoże poprawić albo napisać do agencji.',
  uk:'Ваші записані зміни по днях. Якщо години записано хибно, тут видно зміну, а помічник допоможе виправити або написати агентству.'},
 'timecards:agency':{ru:'Учёт времени всех работников: записанные смены, проверка и исправления. Это источник часов для табеля и расчётных листков: сначала часы здесь, потом деньги в листках.',
  pl:'Ewidencja czasu wszystkich pracowników: zapisane zmiany, sprawdzanie i poprawki. To źródło godzin do karty i rozliczeń: najpierw godziny tutaj, potem pieniądze w rozliczeniach.',
  uk:'Облік часу всіх працівників: записані зміни, перевірка й виправлення. Це джерело годин для табеля й листків: спочатку години тут, потім гроші в листках.'},
 'factory-timecards':{ru:'Часы по производству и полученные табели от руководителей. Проверенные часы дальше идут в расчёт.',
  pl:'Godziny zakładu i otrzymane karty czasu od brygadzistów. Sprawdzone godziny idą dalej do rozliczenia.',
  uk:'Години по виробництву й отримані табелі від керівників. Перевірені години далі йдуть у розрахунок.'},
 schedule:{ru:'График: кто и когда должен выйти. График — это план, а записанные смены — факт. Если по графику смена, а часов нет, помощник напомнит.',
  pl:'Grafik: kto i kiedy ma przyjść. Grafik to plan, a zapisane zmiany to fakt. Jeśli w grafiku jest zmiana, a godzin brak, asystent przypomni.',
  uk:'Графік: хто і коли має вийти. Графік — це план, а записані зміни — факт. Якщо за графіком зміна, а годин немає, помічник нагадає.'},
 absence:{ru:'Если не выйдете на работу, сообщите здесь или просто скажите помощнику. Агентство или руководитель получат понятное уведомление с датой.',
  pl:'Jeśli nie przyjdziesz do pracy, zgłoś to tutaj albo powiedz asystentowi. Agencja lub brygadzista dostaną jasne powiadomienie z datą.',
  uk:'Якщо не вийдете на роботу, повідомте тут або просто скажіть помічнику. Агентство чи керівник отримають зрозуміле сповіщення з датою.'},
 messages:{ru:'Переписка внутри Timeax: агентство, руководитель и работники. Помощник может сам составить сообщение и отправить после вашего подтверждения.',
  pl:'Korespondencja w Timeax: agencja, brygadzista i pracownicy. Asystent może sam ułożyć wiadomość i wysłać po Twoim potwierdzeniu.',
  uk:'Листування всередині Timeax: агентство, керівник і працівники. Помічник може сам скласти повідомлення й надіслати після вашого підтвердження.'},
 notifications:{ru:'Уведомления: отсутствия, табели, проверки и расчётные листки. Здесь видно, что требует вашего внимания.',
  pl:'Powiadomienia: nieobecności, karty czasu, sprawdzenia i rozliczenia. Tu widać, co wymaga Twojej uwagi.',
  uk:'Сповіщення: відсутності, табелі, перевірки й розрахункові листки. Тут видно, що потребує вашої уваги.'},
 payslips:{ru:'Расчётные листки за месяц. Для работника это готовый расчёт, для компании — черновики, проверка ставок и выдача работникам после подтверждения.',
  pl:'Rozliczenia wynagrodzeń za miesiąc. Dla pracownika to gotowe rozliczenie, dla firmy — wersje robocze, sprawdzenie stawek i wydanie pracownikom po potwierdzeniu.',
  uk:'Розрахункові листки за місяць. Для працівника це готовий розрахунок, для компанії — чернетки, перевірка ставок і видача працівникам після підтвердження.'},
 timesheets:{ru:'Месячные табели: проверенные часы собираются в табель и отправляются дальше на расчёт.',
  pl:'Miesięczne karty czasu: sprawdzone godziny zbierają się w kartę i idą dalej do rozliczenia.',
  uk:'Місячні табелі: перевірені години збираються в табель і надсилаються далі на розрахунок.'},
 accountants:{ru:'Приглашения бухгалтера: бухгалтер видит нужные данные для расчёта, не получая лишнего доступа.',
  pl:'Zaproszenia księgowego: księgowy widzi dane potrzebne do rozliczenia, bez zbędnego dostępu.',
  uk:'Запрошення бухгалтера: бухгалтер бачить потрібні дані для розрахунку, без зайвого доступу.'},
 subscription:{ru:'Подписка и места: сколько работников может пользоваться кабинетом и что доступно по тарифу.',
  pl:'Subskrypcja i miejsca: ilu pracowników może korzystać z panelu i co obejmuje plan.',
  uk:'Підписка й місця: скільки працівників може користуватися кабінетом і що доступно за тарифом.'},
 settings:{ru:'Настройки компании: данные, площадки и правила кабинета. Менять здесь стоит осторожно — это влияет на всех.',
  pl:'Ustawienia firmy: dane, zakłady i zasady panelu. Zmieniaj ostrożnie — wpływa to na wszystkich.',
  uk:'Налаштування компанії: дані, майданчики й правила кабінету. Змінювати тут варто обережно — це впливає на всіх.'},
 assistant:{ru:'Это я, помощник. Спросите своими словами или голосом: часы, зарплата, отсутствие, сообщение агентству, расчётные листки. Я сам проверю данные и сделаю шаги, а отправку попрошу подтвердить.',
  pl:'To ja, asystent. Zapytaj swoimi słowami lub głosem: godziny, wynagrodzenie, nieobecność, wiadomość do agencji, rozliczenia. Sam sprawdzę dane i wykonam kroki, a wysyłkę poproszę potwierdzić.',
  uk:'Це я, помічник. Запитайте своїми словами або голосом: години, зарплата, відсутність, повідомлення агентству, розрахункові листки. Я сам перевірю дані й зроблю кроки, а надсилання попрошу підтвердити.'},
};

const FALLBACK:Record<TourLang,(label:string)=>string>={
 ru:label=>`Раздел «${label}» вашего кабинета. Он связан с остальными: данные отсюда помощник учитывает, когда отвечает и действует по вашим просьбам.`,
 pl:label=>`Dział „${label}” Twojego panelu. Łączy się z pozostałymi: asystent uwzględnia te dane, gdy odpowiada i działa na Twoją prośbę.`,
 uk:label=>`Розділ «${label}» вашого кабінету. Він пов’язаний з іншими: помічник враховує ці дані, коли відповідає й діє за вашими проханнями.`};

export function buildTourSteps(role:string,_kind:string,menu:TourMenuItem[],lang:TourLang):TourStep[]{
 // Steps follow the visible menu of this account in menu order, so every
 // section the user can see is explained; sections hidden by cabinet
 // settings never reach this list. Role/kind/menu come from the real
 // workspace access, not from guessing.
 const steps:TourStep[]=[];
 const seen=new Set<string>();
 for(const item of menu){
  if(seen.has(item.section))continue;
  seen.add(item.section);
  const id=item.section;
  const variant=id==='home'&&(role==='agency_admin'||role==='factory_admin')?'home:agency'
   :id==='home'&&role==='team_leader'?'home:leader'
   :id==='timecards'&&role!=='worker'?'timecards:agency':id;
  const text=TEXT[variant]?.[lang]??TEXT[id]?.[lang]??FALLBACK[lang](item.label);
  steps.push({id,title:item.label,text,target:id,path:item.path});
  if(id==='schedule'&&role==='worker'){
   // Workers report absence from the calendar button / absence section;
   // only show the step where that action exists.
   steps.push({id:'absence',title:TOUR_COPY[lang].absenceTitle,text:TEXT.absence[lang]!,
    target:'absence',path:menu.find(m=>m.section==='home')?.path});
  }
 }
 steps.push({id:'assistant',title:TOUR_COPY[lang].assistantTitle,text:TEXT.assistant[lang]!,target:'assistant'});
 return steps;
}
