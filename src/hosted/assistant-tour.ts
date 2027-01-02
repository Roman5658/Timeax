// Guided tour («help»): steps are built only from the real cabinet menu of
// the current role, with the real translated labels the user sees. The tour
// only highlights and explains; it never changes data.
export type TourLang='pl'|'ru'|'uk'|'en';
export type TourMenuItem={section:string;label:string;path:string};
export type TourStep={id:string;title:string;text:string;target:string;path?:string;menuTarget?:string;
 // Real label of the menu item the visible path presses, when it
 // differs from the step title (rate step presses «Рассчитать
 // зарплату»; templates/absence live on the home screen, so the
 // path presses the home item and must say so).
 menuLabel?:string;
 // Explicit data-tour-element keys the step text actually talks
 // about, shown in order inside the step. No key = the section
 // heading only; a foreign button is never substituted.
 elements?:string[]};

const HELP=/^(help|show me around|tour|тур|покажи тур|guide me|how does (this|the app) work|помощь|помогите|помоги|pomoc|pomocy|dopomoga|допомога|допоможіть|как пользоваться|как пользоваться приложением|объясни приложение|объясни как пользоваться|покажи приложение|обзор приложения|jak korzystać|jak działa aplikacja|wyjaśnij aplikację|pokaż aplikację|як користуватися|поясни застосунок|покажи застосунок)[\s!.?]*$/i;
export function isHelpRequest(text:string){return HELP.test(text.trim())}
const HIDE_TOUR=/^(скрыть тур|спрятать тур|убрать тур|ukryj tur|schowaj tur|сховати тур|прибрати тур|hide (the )?tour)[\s!.?]*$/i;
export function isHideTourRequest(text:string){return HIDE_TOUR.test(text.trim())}

export const TOUR_COPY={
 pl:{tour:'Tur',start:'Rozpocznij przegląd',intro:'Pokażę po kolei, co jest w Twoim panelu i jak to się łączy. Ekran się przyciemni, a ja podświetlę każdy dział.',
  close:'Zamknij',done:'Gotowe',open:'Otwórz dział',back:'Wstecz',ask:'Zapytaj o ten dział',askPlaceholder:'Pytanie o ten dział…',resumeTour:'Wróć do turu',tourPaused:'Tur czeka',hideTour:'Ukryj przycisk turu',showTour:'Pokaż przycisk turu',hideTourShort:'Ukryj tur',showTourShort:'Pokaż tur',tourHidden:'Przycisk turu ukryty. Napisz help albo tur, aby go przywrócić.',step:(a:number,b:number)=>`Krok ${a} z ${b}`,
  assistantTitle:'Asystent Timeax',absenceTitle:'Zgłoś nieobecność',rateTitle:'Twoja stawka i zarobki',templatesTitle:'Moje szablony zmian',
  loading:(title:string,sec:number)=>`Ładuję dział „${title}”… ${sec} s`,loadingWait:'Czekam, aż dział naprawdę się załaduje (najdłużej 15 sekund), i dopiero wtedy go pokażę. Nie opisuję tego, czego jeszcze nie widać.',emptyNote:'Danych tu jeszcze nie ma — to normalne na początku. Pokazuję, jak ten dział będzie działał, gdy pojawią się dane.',returnHome:(label:string)=>`Wracamy do głównego panelu „${label}”. Stąd zaczyna się praca: najważniejsze widać od razu, a do działów wchodzi się przez menu. Tur zakończony — zamknij go przyciskiem „Gotowe”.`,
  loadTimeout:(title:string,sec:number)=>`Dział „${title}” nie załadował się w ${sec} s. Nie będę zgadywać, co w nim jest. Możesz poczekać jeszcze, przejść dalej albo zamknąć tur.`,
  waitMore:'Poczekaj jeszcze',stop:'Stop',next:'Dalej',askShort:'Pytanie',collapseHint:'Zwiń podpowiedź',expandHint:'Rozwiń podpowiedź',collapseShort:'Zwiń',expandShort:'Rozwiń',cursorMoving:(label:string)=>`Asystent przechodzi do: ${label}`,cursorPress:(label:string)=>`Asystent naciska: ${label}`,cursorStopped:'Zatrzymano — działanie nie zostało wykonane.',refreshing:'Odświeżam dział bez przeładowania strony…',openingMenu:'Otwieram menu…',openingSection:(title:string)=>`Otwieram w menu dział „${title}”…`},
 ru:{tour:'Тур',start:'Начать обзор',intro:'Покажу по шагам, что есть в вашем кабинете и как всё связано. Экран затемнится, а я подсвечу каждый раздел.',
  close:'Закрыть',done:'Готово',open:'Открыть раздел',back:'Назад',ask:'Спросить про раздел',askPlaceholder:'Вопрос про этот раздел…',resumeTour:'Вернуться к туру',tourPaused:'Тур ждёт',hideTour:'Скрыть кнопку «Тур»',showTour:'Показать кнопку «Тур»',hideTourShort:'Скрыть тур',showTourShort:'Показать тур',tourHidden:'Кнопка «Тур» скрыта. Напишите help или «тур», чтобы вернуть её.',step:(a:number,b:number)=>`Шаг ${a} из ${b}`,
  assistantTitle:'Помощник Timeax',absenceTitle:'Сообщить об отсутствии',rateTitle:'Ваша ставка и заработок',templatesTitle:'Мои шаблоны смен',
  loading:(title:string,sec:number)=>`Загружаю раздел «${title}»… ${sec} с`,loadingWait:'Жду, пока раздел действительно загрузится (не дольше 15 секунд), и только потом покажу его. Не рассказываю о том, чего ещё не видно.',emptyNote:'Данных здесь пока нет — для нового пользователя это нормально. Показываю, как раздел будет работать, когда данные появятся.',returnHome:(label:string)=>`Возвращаемся в главный кабинет «${label}». Отсюда начинается работа: главное видно сразу, а в разделы заходят через меню. Тур закончен — закройте его кнопкой «Готово».`,
  loadTimeout:(title:string,sec:number)=>`Раздел «${title}» не загрузился за ${sec} с. Не буду выдумывать, что внутри. Можно подождать ещё, нажать «Дальше» или закрыть тур.`,
  waitMore:'Подождать ещё',stop:'Стоп',next:'Дальше',askShort:'Вопрос',collapseHint:'Свернуть подсказку',expandHint:'Развернуть подсказку',collapseShort:'Свернуть',expandShort:'Развернуть',cursorMoving:(label:string)=>`Помощник переходит к: ${label}`,cursorPress:(label:string)=>`Помощник нажимает: ${label}`,cursorStopped:'Остановлено — действие не выполнено.',refreshing:'Обновляю раздел без перезагрузки страницы…',openingMenu:'Открываю меню…',openingSection:(title:string)=>`Открываю в меню раздел «${title}»…`},
 uk:{tour:'Тур',start:'Почати огляд',intro:'Покажу по кроках, що є у вашому кабінеті і як усе пов’язано. Екран затемниться, а я підсвічу кожен розділ.',
  close:'Закрити',done:'Готово',open:'Відкрити розділ',back:'Назад',ask:'Запитати про розділ',askPlaceholder:'Питання про цей розділ…',resumeTour:'Повернутися до туру',tourPaused:'Тур чекає',hideTour:'Сховати кнопку «Тур»',showTour:'Показати кнопку «Тур»',hideTourShort:'Сховати тур',showTourShort:'Показати тур',tourHidden:'Кнопку «Тур» сховано. Напишіть help або «тур», щоб повернути її.',step:(a:number,b:number)=>`Крок ${a} з ${b}`,
  assistantTitle:'Помічник Timeax',absenceTitle:'Повідомити про відсутність',rateTitle:'Ваша ставка й заробіток',templatesTitle:'Мої шаблони змін',
  loading:(title:string,sec:number)=>`Завантажую розділ «${title}»… ${sec} с`,loadingWait:'Чекаю, поки розділ справді завантажиться (не довше 15 секунд), і лише тоді покажу його. Не розповідаю про те, чого ще не видно.',emptyNote:'Даних тут поки немає — для нового користувача це нормально. Показую, як розділ працюватиме, коли дані з’являться.',returnHome:(label:string)=>`Повертаємося в головний кабінет «${label}». Звідси починається робота: головне видно одразу, а в розділи заходять через меню. Тур закінчено — закрийте його кнопкою «Готово».`,
  loadTimeout:(title:string,sec:number)=>`Розділ «${title}» не завантажився за ${sec} с. Не вигадуватиму, що всередині. Можна почекати ще, натиснути «Далі» або закрити тур.`,
  waitMore:'Почекати ще',stop:'Стоп',next:'Далі',askShort:'Питання',collapseHint:'Згорнути підказку',expandHint:'Розгорнути підказку',collapseShort:'Згорнути',expandShort:'Розгорнути',cursorMoving:(label:string)=>`Помічник переходить до: ${label}`,cursorPress:(label:string)=>`Помічник натискає: ${label}`,cursorStopped:'Зупинено — дію не виконано.',refreshing:'Оновлюю розділ без перезавантаження сторінки…',openingMenu:'Відкриваю меню…',openingSection:(title:string)=>`Відкриваю в меню розділ «${title}»…`},
 en:{tour:'Tour',start:'Start the tour',intro:'I will walk through your workspace step by step and show how everything connects. The screen will dim and I will highlight each section.',
  close:'Close',done:'Done',open:'Open section',back:'Back',ask:'Ask about this section',askPlaceholder:'A question about this section…',resumeTour:'Back to the tour',tourPaused:'Tour is waiting',hideTour:'Hide the Tour button',showTour:'Show the Tour button',hideTourShort:'Hide tour',showTourShort:'Show tour',tourHidden:'The Tour button is hidden. Type help or “tour” to bring it back.',
  step:(a:number,b:number)=>`Step ${a} of ${b}`,
  assistantTitle:'Timeax assistant',absenceTitle:'Report absence',rateTitle:'Your rate and earnings',templatesTitle:'My shift templates',
  loading:(title:string,sec:number)=>`Loading the “${title}” section… ${sec}s`,loadingWait:'Waiting until the section really loads (15 seconds at most) before showing it. I will not describe what is not visible yet.',emptyNote:'There is no data here yet — that is normal for a new user. I am showing how this section will work once data appears.',returnHome:(label:string)=>`Back to the main workspace, “${label}”. Work starts here: the essentials are visible at once, and sections open from the menu. The tour is finished — close it with “Done”.`,
  loadTimeout:(title:string,sec:number)=>`The “${title}” section did not load within ${sec}s. I will not invent what is inside. You can wait longer, press Next, or close the tour.`,
  waitMore:'Wait longer',stop:'Stop',next:'Next',askShort:'Question',collapseHint:'Collapse hint',expandHint:'Expand hint',collapseShort:'Collapse',expandShort:'Expand',cursorMoving:(label:string)=>`Assistant moves to: ${label}`,cursorPress:(label:string)=>`Assistant presses: ${label}`,cursorStopped:'Stopped — the action was not performed.',refreshing:'Refreshing the section without reloading the page…',openingMenu:'Opening the menu…',openingSection:(title:string)=>`Opening “${title}” from the menu…`},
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

// English explanations (mirror the en menu labels) and extra role
// variants: the same section means different work for a worker, a
// foreman, an agency and a factory, so the tour accents differ.
const TEXT_EN:Record<string,string>={
 home:'The home of your workspace: the calendar of shifts and absences, recorded hours and the preliminary amount for the month. You can see what is already recorded and what is still only scheduled.',
 'home:agency':'The company overview: worksites, workers and hours for the month in one place. From here you move to time tracking and payslips.',
 'home:leader':'The foreman dashboard: your team, shifts awaiting review and timesheets. The chain is simple: the schedule sets the shifts, you review the hours, then they go into the timesheet.',
 setup:'The productions and worksites where your people work. A worker belongs to a worksite, so hours and the schedule are counted per workplace.',
 workers:'All workers: invitations, cards and access. From here a person enters the schedule and time tracking.',
 'own-workers':'Your shifts and hours. A recorded shift lands in the calendar and then in the monthly calculation.',
 teams:'Teams and worksite managers: who is responsible for whom and who reviews the shifts.',
 timecards:'Your recorded shifts day by day. If the hours look wrong, the shift is visible here and the assistant can help fix it or write to the agency.',
 'timecards:agency':'Time tracking for all workers: recorded shifts, review and corrections. This is the source of hours for the timesheet and payslips: first the hours here, then the money in the payslips.',
 'factory-timecards':'Worksite hours and the timesheets received from foremen. Reviewed hours move on to payroll.',
 schedule:'The schedule: who should come and when. The schedule is the plan, recorded shifts are the fact. If a shift is scheduled but no hours are recorded, the assistant will remind you.',
 absence:'If you will not come to work, report it here or just tell the assistant. The agency or foreman gets a clear warning with the date.',
 messages:'Correspondence inside Timeax: agency, foreman and workers. The assistant can compose a message itself and send it after your confirmation.',
 notifications:'Notifications: absences, timesheets, reviews and payslips. Here you see what needs your attention.',
 payslips:'Payslips for the month. For a worker this is the finished calculation; for the company, drafts, rate checks and issuing to workers after confirmation.',
 timesheets:'Monthly timesheets: reviewed hours collect into a timesheet and go on to payroll.',
 accountants:'Accountant invitations: the accountant sees the data needed for payroll without extra access.',
 subscription:'Subscription and seats: how many workers can use the workspace and what the plan includes.',
 settings:'Company settings: details, worksites and workspace rules. Change things here carefully — it affects everyone.',
 assistant:'That is me, the assistant. Ask in your own words or by voice: hours, salary, absence, a message to the agency, payslips. I check the data and do the steps myself, and ask you to confirm before sending.',
};
const ROLE_TEXT:Record<string,Partial<Record<TourLang,string>>>={
 'payslips:worker':{ru:'Ваши выпущенные расчётные листки: сумма берётся из проверенных часов за месяц. Если цифра не сходится, спросите помощника — он покажет часы, из которых она собралась.',
  pl:'Twoje wydane rozliczenia: kwota bierze się ze sprawdzonych godzin za miesiąc. Jeśli liczba się nie zgadza, zapytaj asystenta — pokaże godziny, z których powstała.',
  uk:'Ваші видані розрахункові листки: сума береться з перевірених годин за місяць. Якщо цифра не сходиться, запитайте помічника — він покаже години, з яких вона зібралася.',
  en:'Your issued payslips: the amount comes from the reviewed hours for the month. If a figure looks off, ask the assistant — it will show the hours behind it.'},
 'payslips:agency':{ru:'Расчётные листки компании: черновики собираются из проверенных часов и сохранённых ставок, вы проверяете суммы и выпускаете листки в кабинеты работников. Без вашего подтверждения помощник ничего не выдаёт.',
  pl:'Rozliczenia firmy: szkice zbierają się ze sprawdzonych godzin i zapisanych stawek, sprawdzasz kwoty i wydajesz rozliczenia do gabinetów pracowników. Bez Twojego potwierdzenia asystent nic nie wydaje.',
  uk:'Розрахункові листки компанії: чернетки збираються з перевірених годин і збережених ставок, ви перевіряєте суми й випускаєте листки в кабінети працівників. Без вашого підтвердження помічник нічого не видає.',
  en:'Company payslips: drafts collect from reviewed hours and saved rates, you check the amounts and issue the payslips into the workers’ workspaces. The assistant issues nothing without your confirmation.'},
 'schedule:leader':{ru:'График вашей команды: кто и когда должен выйти. По графику видно, у кого смена есть, а записанных часов нет, — это пропущенная отметка или отсутствие, и помощник поможет разобраться.',
  pl:'Grafik Twojego zespołu: kto i kiedy ma przyjść. Widać, kto ma zmianę, a nie ma zapisanych godzin — to brak odbicia albo nieobecność, asystent pomoże to wyjaśnić.',
  uk:'Графік вашої команди: хто і коли має вийти. За графіком видно, у кого зміна є, а записаних годин немає, — це пропущена відмітка або відсутність, і помічник допоможе розібратися.',
  en:'Your team’s schedule: who should come and when. It shows who has a shift but no recorded hours — a missed clock-in or an absence — and the assistant helps sort it out.'},
 'workers:leader':{ru:'Ваша команда: кто работает на площадке и чьи смены вы проверяете. Отсюда видно, кого не хватает в графике.',
  pl:'Twój zespół: kto pracuje na zakładzie i czyje zmiany sprawdzasz. Stąd widać, kogo brakuje w grafiku.',
  uk:'Ваша команда: хто працює на майданчику і чиї зміни ви перевіряєте. Звідси видно, кого не вистачає в графіку.',
  en:'Your team: who works at the worksite and whose shifts you review. From here you can see who is missing from the schedule.'},
 'workers:factory':{ru:'Работники производства: свои сотрудники и люди агентств на ваших площадках. Кто чей — видно по принадлежности, часы считаются по месту работы.',
  pl:'Pracownicy produkcji: własni pracownicy i ludzie agencji na Twoich zakładach. Kto jest czyj, widać po przynależności, godziny liczą się według miejsca pracy.',
  uk:'Працівники виробництва: свої співробітники й люди агентств на ваших майданчиках. Хто чий — видно за належністю, години рахуються за місцем роботи.',
  en:'Production workers: your own staff and agency people at your worksites. Who belongs to whom is visible, and hours are counted per workplace.'},
};

const FALLBACK:Record<TourLang,(label:string)=>string>={
 ru:label=>`Раздел «${label}» вашего кабинета. Он связан с остальными: данные отсюда помощник учитывает, когда отвечает и действует по вашим просьбам.`,
 pl:label=>`Dział „${label}” Twojego panelu. Łączy się z pozostałymi: asystent uwzględnia te dane, gdy odpowiada i działa na Twoją prośbę.`,
 uk:label=>`Розділ «${label}» вашого кабінету. Він пов’язаний з іншими: помічник враховує ці дані, коли відповідає й діє за вашими проханнями.`,
 en:label=>`The “${label}” section of your workspace. It connects with the rest: the assistant uses this data when answering and acting on your requests.`};


// Worker-only steps the menu does not list (live defect 2027-01-02: the
// guide never showed the personal rate or the template buttons, so the
// worker did not learn either exists). The rate step opens the real
// «Рассчитать зарплату» drawer from the menu; the templates step shows
// the template panel on the worker home. The server plan appends the
// recording-mode sentence (self-record vs NFC) to the templates text.
export type TourPersonalRate={basis:'gross'|'net';cents:number};
const RATE_TEXT:Record<TourLang,(rate?:TourPersonalRate)=>string>={
 ru:rate=>'Здесь вы вводите свою ставку в час и выбираете, netto это или brutto. После сохранения в кабинете видна предварительная сумма заработка за месяц по записанным часам. Ставка хранится на этом устройстве и расчётный листок не меняет.'
  +(rate?` Сейчас у вас стоит ${rate.basis==='net'?'netto':'brutto'} ${(rate.cents/100).toFixed(2).replace('.',',')} zł в час — сумма в кабинете считается по ней.`:''),
 pl:rate=>'Tutaj wpisujesz swoją stawkę godzinową i wybierasz, czy to netto, czy brutto. Po zapisaniu w panelu widać wstępną kwotę zarobków za miesiąc według zapisanych godzin. Stawka jest zapisana na tym urządzeniu i nie zmienia rozliczenia.'
  +(rate?` Teraz masz ustawione ${rate.basis==='net'?'netto':'brutto'} ${(rate.cents/100).toFixed(2).replace('.',',')} zł za godzinę — kwota w panelu liczy się według niej.`:''),
 uk:rate=>'Тут ви вводите свою ставку за годину й обираєте, netto це чи brutto. Після збереження в кабінеті видно попередню суму заробітку за місяць за записаними годинами. Ставка зберігається на цьому пристрої й розрахунковий листок не змінює.'
  +(rate?` Зараз у вас стоїть ${rate.basis==='net'?'netto':'brutto'} ${(rate.cents/100).toFixed(2).replace('.',',')} zł за годину — сума в кабінеті рахується за нею.`:''),
 en:rate=>'Here you enter your own hourly rate and choose whether it is net or gross. After saving, the workspace shows the preliminary earnings for the month from your recorded hours. The rate stays on this device and does not change the payslip.'
  +(rate?` Yours is currently ${rate.basis==='net'?'net':'gross'} ${(rate.cents/100).toFixed(2)} zł per hour — the amount in the workspace is calculated from it.`:''),
};
const TEMPLATES_TEXT:Record<TourLang,string>={
 ru:'Кнопки-шаблоны смен: «+» создаёт шаблон своим временем, например с 7 до 15, или скажите помощнику «создай шаблон с 7 до 15». «Расставить шаблоны» — перетащить кнопки по экрану за ручку. Записывает ли кнопка смену, зависит от режима площадки.',
 pl:'To Twoje przyciski-szablony zmian. Przycisk „+” tworzy szablon z Twoimi godzinami, np. od 7 do 15 — albo powiedz asystentowi „utwórz szablon od 7 do 15”. Przyciski rozmieścisz na ekranie: „Rozmieść szablony”, przeciągnij szablon za uchwyt, Enter przypina, strzałki przesuwają, strzałka powrotu chowa go z powrotem na listę. Czy przycisk zapisuje zmianę, zależy od trybu zakładu.',
 uk:'Це ваші кнопки-шаблони змін. Кнопка «+» створює шаблон вашим часом, наприклад з 7 до 15, — або просто скажіть помічнику «створи шаблон з 7 до 15». Кнопки можна розставити по екрану: «Розмістити шаблони», перетягніть шаблон за ручку, Enter закріплює, стрілки пересувають, стрілка повернення ховає назад у список. Чи записує кнопка зміну, залежить від режиму майданчика.',
 en:'These are your shift template buttons. The “+” button creates a template with your own times, for example 7 to 15 — or just tell the assistant “create a template from 7 to 15”. Arrange the buttons on screen with “Arrange templates”: drag a template by its handle, Enter pins it, arrow keys move it, the return arrow puts it back into the list. Whether the button records a shift depends on the worksite mode.',
};

// Elements each step text names, in the order the guide scrolls to
// and highlights them inside the step (live defect 2027-01-02: the
// «Мой кабинет» step talked about the month summary while the cursor
// stood on the absence button). Only elements carrying the matching
// data-tour-element marker are ever framed; a missing one (no
// personal rate yet, so no earnings strip) is skipped, never replaced
// by another button.
export const TOUR_STEP_ELEMENTS:Record<string,string[]>={
 home:['home-hours','home-shifts','home-earnings','home-calendar'],
 'personal-rate':['personal-rate-amount','personal-rate-basis'],
 templates:['templates-panel','templates-add'],
 absence:['absence-form','absence-send'],
};
export const TOUR_ELEMENT_DWELL_MS=2400;
// Real menu label of the personal-rate item in each language (the
// personalPay.action copy the cabinet menu renders).
export const TOUR_RATE_MENU_LABEL:Record<TourLang,string>={
 ru:'Рассчитать зарплату',pl:'Oblicz wynagrodzenie',
 uk:'Розрахувати зарплату',en:'Calculate pay'};
// The section heading is a highlight target only when the step is
// about the section itself. Steps that name concrete elements
// (worker home cards, rate field, template panel) or a concrete
// button (absence, assistant) must frame those, never the heading
// (live defect 2027-01-02: rate step framed «Мой кабинет»).
export function tourStepUsesHeading(
 step:{id:string;elements?:string[]}):boolean{
 return !step.elements?.length
  &&step.id!=='absence'&&step.id!=='assistant';
}
// Which element of the sequence is shown readyForMs after the section
// loaded: one at a time, then it stays on the last — the person moves
// to the next step with «Дальше», there is no step auto-advance.
export function tourElementIndex(count:number,readyForMs:number,
 dwellMs:number=TOUR_ELEMENT_DWELL_MS):number{
 if(count<=0)return -1;
 return Math.min(count-1,Math.max(0,Math.floor(Math.max(0,readyForMs)/dwellMs)));
}

export function buildTourSteps(role:string,_kind:string,menu:TourMenuItem[],lang:TourLang,options:{personalRate?:TourPersonalRate}={}):TourStep[]{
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
   :id==='timecards'&&role!=='worker'?'timecards:agency'
   :id==='payslips'&&role==='worker'?'payslips:worker'
   :id==='payslips'&&role==='agency_admin'?'payslips:agency'
   :id==='schedule'&&role==='team_leader'?'schedule:leader'
   :id==='workers'&&role==='team_leader'?'workers:leader'
   :id==='workers'&&role==='factory_admin'?'workers:factory':id;
  const text=ROLE_TEXT[variant]?.[lang]??TEXT[variant]?.[lang]
   ??(lang==='en'?TEXT_EN[variant]??TEXT_EN[id]:undefined)
   ??TEXT[id]?.[lang]??FALLBACK[lang](item.label);
  steps.push({id,title:item.label,text,target:id,path:item.path,
   // The worker home text names the hours/shifts/earnings cards and
   // the calendar — those, in that order, are what gets highlighted.
   ...(id==='home'&&role==='worker'?{elements:TOUR_STEP_ELEMENTS.home}:{})});
  if(id==='home'&&role==='worker'&&_kind==='agency'){
   // Personal rate and template buttons live on the worker home/menu,
   // not in the menu list — show them explicitly right after home.
   steps.push({id:'personal-rate',title:TOUR_COPY[lang].rateTitle,
    text:RATE_TEXT[lang](options.personalRate),target:'personal-rate',
    menuTarget:'personal-rate-menu',menuLabel:TOUR_RATE_MENU_LABEL[lang],
    path:item.path,
    elements:TOUR_STEP_ELEMENTS['personal-rate']});
   steps.push({id:'templates',title:TOUR_COPY[lang].templatesTitle,
    text:TEMPLATES_TEXT[lang],target:'templates',path:item.path,
    menuLabel:item.label,
    elements:TOUR_STEP_ELEMENTS.templates});
  }
  if(id==='schedule'&&role==='worker'){
   // Workers report absence from the calendar button / absence section;
   // only show the step where that action exists.
   steps.push({id:'absence',title:TOUR_COPY[lang].absenceTitle,text:TEXT.absence[lang]??TEXT_EN.absence,
    target:'absence',path:menu.find(m=>m.section==='home')?.path,
    menuLabel:menu.find(m=>m.section==='home')?.label,
    elements:TOUR_STEP_ELEMENTS.absence});
  }
 }
 steps.push({id:'assistant',title:TOUR_COPY[lang].assistantTitle,text:TEXT.assistant[lang]??TEXT_EN.assistant,target:'assistant'});
 // The tour ends back home, through the same visible menu path
 // (live request 2027-01-02: it left the person on the payslips
 // screen). The final step opens the role's main section, shows
 // that we are back, and only then does the person close the guide.
 const homeItem=menu.find(item=>item.section==='home')??menu[0];
 if(homeItem)steps.push({id:'return-home',title:homeItem.label,
  text:TOUR_COPY[lang].returnHome(homeItem.label),
  target:homeItem.section,path:homeItem.path});
 return steps;
}

// Server tour plan (capability map + role + visible menu, optionally
// rephrased by Gemini): personalised text wins, otherwise the built-in
// explanation gains the server's connective chain sentence. Step order,
// titles and targets always stay the client's real menu.
export type TourPlanStep={id:string;title?:string;text?:string;chain?:string|null};
export function applyTourPlan(steps:TourStep[],plan:{intro?:string;steps?:TourPlanStep[]}|null|undefined,options:{kind?:string}={}):TourStep[]{
 if(!plan?.steps?.length)return steps;
 const byId=new Map(plan.steps.map(step=>[step.id,step]));
 const merged=steps.map(step=>{
  const planned=byId.get(step.id);
  if(!planned)return step;
  // Rate/templates explanations carry concrete how-to steps (and the
  // recording mode); a model rephrase must not replace them, only the
  // deterministic chain sentence is appended.
  if(step.id!=='personal-rate'&&step.id!=='templates'&&step.id!=='return-home'
   &&planned.text&&planned.text.length>=20)return {...step,text:planned.text};
  if(planned.chain&&!step.text.includes(planned.chain))
   return {...step,text:step.text+' '+planned.chain};
  return step;
 });
 // Never lose the worker rate/templates steps if the client list was
 // built without them: insert them from the server plan before the
 // final assistant step, with the real targets the guide highlights.
 // A factory worker has neither panel, so never insert them there
 // even if a stale plan carries them.
 for(const id of options.kind==='factory'?[]:['personal-rate','templates']){
  if(merged.some(step=>step.id===id))continue;
  const planned=byId.get(id);
  if(!planned)continue;
  const home=merged.find(step=>step.id==='home');
  const at=merged.findIndex(step=>step.id==='assistant');
  merged.splice(at>=0?at:merged.length,0,{id,
   title:planned.title??id,text:planned.text??planned.chain??'',
   target:id,path:home?.path,elements:TOUR_STEP_ELEMENTS[id],
   ...(id==='personal-rate'?{menuTarget:'personal-rate-menu'}:{})});
 }
 return merged;
}

// Tour card placement: the card must never cover the highlighted
// element it explains (live defect 2027-01-02: card over the shown
// area). Pure geometry so it is testable: try the side opposite the
// element's centre first, then the other sides, clamped into the
// viewport; the first placement that does not overlap the highlight
// wins. On phones the card is a compact bottom sheet and the caller
// scrolls the element above it.
export type TourRect={top:number;left:number;width:number;height:number};
export function tourCardPlacement(
 rect:TourRect|null,
 viewport:{width:number;height:number},
 card:{width:number;height:number},
):{top:number;left:number;side:'bottom'|'top'|'right'|'left'|'center'}{
 const margin=12,gap=14;
 const width=Math.min(card.width,viewport.width-margin*2);
 const height=Math.min(card.height,viewport.height-margin*2);
 const clampX=(x:number)=>Math.min(Math.max(x,margin),Math.max(margin,viewport.width-width-margin));
 const clampY=(y:number)=>Math.min(Math.max(y,margin),Math.max(margin,viewport.height-height-margin));
 if(!rect)return {top:clampY(viewport.height-height-margin),left:clampX((viewport.width-width)/2),side:'center'};
 const overlaps=(top:number,left:number)=>
  left<rect.left+rect.width+6&&left+width>rect.left-6
  &&top<rect.top+rect.height+6&&top+height>rect.top-6;
 const centerX=rect.left+rect.width/2,centerY=rect.top+rect.height/2;
 const candidates:{top:number;left:number;side:'bottom'|'top'|'right'|'left'}[]=[
  {side:'bottom',top:rect.top+rect.height+gap,left:clampX(centerX-width/2)},
  {side:'top',top:rect.top-height-gap,left:clampX(centerX-width/2)},
  {side:'right',top:clampY(centerY-height/2),left:rect.left+rect.width+gap},
  {side:'left',top:clampY(centerY-height/2),left:rect.left-width-gap},
 ];
 // Opposite side first: element in the top half -> card below it, etc.
 candidates.sort((a,b)=>{
  const score=(side:string)=>side===(centerY<viewport.height/2?'bottom':'top')?0
   :side===(centerX<viewport.width/2?'right':'left')?1:2;
  return score(a.side)-score(b.side);
 });
 for(const candidate of candidates){
  const top=clampY(candidate.top),left=clampX(candidate.left);
  // A candidate that had to be clamped back over the element is not
  // a real placement on that side.
  if(Math.abs(top-candidate.top)>1&&candidate.side!=='right'&&candidate.side!=='left')continue;
  if(Math.abs(left-candidate.left)>1&&(candidate.side==='right'||candidate.side==='left'))continue;
  if(!overlaps(top,left))return {top,left,side:candidate.side};
 }
 // Element fills most of the screen (wide heading + tall card): put
 // the compact card at the edge farthest from the element centre and
 // let the caller scroll the element into the remaining space.
 const side=centerY<viewport.height/2?'bottom':'top';
 return {top:side==='bottom'?clampY(viewport.height-height-margin):margin,
  left:clampX((viewport.width-width)/2),side};
}


// --- Visible navigation path ----------------------------------------------
// The guide must show WHERE a section is opened from, not just the
// already-open page (live defect 2027-01-02): on every step the cursor
// opens the menu (phones), moves to the section's menu item, presses
// it, and only then explains the opened section. On wider screens the
// menu is already visible, so the path starts at the menu item. A step
// without a path (the assistant button) has no menu path.
export type TourNavPhase='menu-button'|'menu-item'|'section';
export function tourNavigationPhases(
 step:{path?:string;menuTarget?:string},menuButtonVisible:boolean,
):TourNavPhase[]{
 if(!step.path&&!step.menuTarget)return ['section'];
 return menuButtonVisible
  ?['menu-button','menu-item','section']
  :['menu-item','section'];
}

// --- Waiting for a section to really load -------------------------------
// The tour must not describe a section that is still loading (cold
// start, slow read, skeleton). The caller probes the DOM and this pure
// function decides: still loading, ready to explain, or honestly timed
// out. Visible content is readiness — a heading alone is not (it can
// render before the section), and a heading is not required either
// (worker home is a calendar without one). A bare empty state gets a
// short grace period (it may be a placeholder) and then counts as
// ready, because "no data yet" is a real, explainable state.
export type SectionLoadProbe={
 hasHeading:boolean;
 hasContent:boolean;
 hasLoadingIndicator:boolean;
 hasEmptyState?:boolean;
};
export type SectionLoadState='loading'|'ready'|'timeout';
export const TOUR_LOAD_TIMEOUT_MS=15000;
export const TOUR_EMPTY_GRACE_MS=1200;
// Visible content wins over a stuck background spinner: if the person
// can already see the calendar/table/list, the section is loaded for
// the tour even if some widget still reports busy (live defect
// 2027-01-02: calendar visible, tour waited the full timeout).
export const TOUR_CONTENT_WINS_MS=3500;
export function assessSectionLoad(
 probe:SectionLoadProbe,
 elapsedMs:number,
 timeoutMs:number=TOUR_LOAD_TIMEOUT_MS,
):{state:SectionLoadState;empty:boolean;reason:'loading-indicator'|'no-heading'|'no-content'|'empty-grace'|'empty'|'ready'|'timeout'}{
 const elapsed=Math.max(0,elapsedMs);
 // A new user has no data yet: a visible empty state is a real,
 // explainable section, not endless loading. After a short grace
 // (it may be a placeholder) it counts as loaded in every section,
 // heading or not, even if a widget still reports busy — and the
 // card honestly says there is no data yet.
 const empty=probe.hasEmptyState===true&&elapsed>=TOUR_EMPTY_GRACE_MS;
 // A heading is a highlight target, not proof of loading: worker home
 // shows the calendar without a page heading, and that is ready.
 const ready=empty||(probe.hasContent
  &&(!probe.hasLoadingIndicator||elapsed>=TOUR_CONTENT_WINS_MS));
 if(ready)return {state:'ready',empty,reason:empty?'empty':'ready'};
 if(elapsed>=timeoutMs)return {state:'timeout',empty:false,reason:'timeout'};
 if(probe.hasLoadingIndicator)return {state:'loading',empty:false,reason:'loading-indicator'};
 if(probe.hasEmptyState)return {state:'loading',empty:false,reason:'empty-grace'};
 if(!probe.hasHeading&&!probe.hasContent)return {state:'loading',empty:false,reason:'no-heading'};
 return {state:'loading',empty:false,reason:'no-content'};
}
// Once a step has really loaded it stays loaded for that step. The
// rate step is the sharp case: the guide opens the salary window,
// shows the field, then closes the window itself — the named
// elements leaving the screen must not flip the finished step back
// to «Загружаю раздел…» and then to a timeout (live defect
// 2027-01-02: closed drawer, then loading, then «не загрузился за
// 99 с»). Same for any section whose content unmounts mid-step.
export function latchTourLoadState<T extends {state:SectionLoadState;empty:boolean}>(
 assessed:T,wasReady:boolean,wasEmpty=false,
):T{
 return wasReady&&assessed.state!=='ready'
  ?{...assessed,state:'ready' as SectionLoadState,empty:wasEmpty}
  :assessed;
}
// Seconds shown on the loading/timeout card never run past the
// promised limit: the wait is at most TOUR_LOAD_TIMEOUT_MS, so the
// card says at most that many seconds, however late a re-measure
// happens (scroll/resize long after the step timed out).
export function tourLoadDisplaySeconds(
 elapsedMs:number,timeoutMs:number=TOUR_LOAD_TIMEOUT_MS,
):number{
 return Math.min(Math.floor(timeoutMs/1000),
  Math.max(0,Math.floor(elapsedMs/1000)));
}
// No auto-advance: the guide waits on each step until the person
// presses «Дальше»/«Назад» or closes it (live request 2027-01-02).

// --- Visible assistant cursor -------------------------------------------
// The cursor is a visual pointer only: it never clicks the DOM. It
// moves to the target, shows a press ring, and only then does the
// existing handler run the action. Pure plan so movement, stopping and
// reduced motion are testable without a browser.
export type CursorPoint={x:number;y:number};
export type CursorPlan={
 from:CursorPoint;to:CursorPoint;
 durationMs:number;pressMs:number;animated:boolean;
};
export function cursorTargetPoint(rect:TourRect):CursorPoint{
 return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
}
export function planCursorMove(
 from:CursorPoint,to:CursorPoint,
 options:{reducedMotion?:boolean}={},
):CursorPlan{
 if(options.reducedMotion){
  // No travelling animation: appear at the target, brief press ring.
  return {from:to,to,durationMs:0,pressMs:260,animated:false};
 }
 const distance=Math.hypot(to.x-from.x,to.y-from.y);
 const durationMs=Math.round(Math.min(950,Math.max(380,320+distance*0.55)));
 return {from,to,durationMs,pressMs:340,animated:distance>4};
}
// One cursor run: 'move' -> 'press' -> 'done' (handler runs), or
// 'stopped' from any phase before done, in which case the handler must
// NOT run. Stopping after done is a no-op — the action already happened.
export type CursorRunPhase='move'|'press'|'done'|'stopped';
export function nextCursorPhase(
 phase:CursorRunPhase,event:'arrived'|'pressed'|'stop',
):CursorRunPhase{
 if(event==='stop')return phase==='done'?'done':'stopped';
 if(phase==='move'&&event==='arrived')return 'press';
 if(phase==='press'&&event==='pressed')return 'done';
 return phase;
}
export function cursorShouldRunHandler(phase:CursorRunPhase){return phase==='done'}

// --- Highlighting named people in an opened section ----------------------
// The server may answer with a navigate action carrying highlight:[names]
// and autoOpen:true ("these workers have no rate"). The client opens the
// section itself, waits for it to load, frames the visible row/card of
// each named person and walks the guide cursor to them one by one. The
// selection is pure so it is testable without a browser: the caller
// collects row/card-like elements (id, text, rect, rendered-or-not) and
// this function picks, per name, the smallest visible element whose text
// carries that name — a nested card beats the list around it, and a
// whole-section container never wins over the person's own row.
export type PeopleCandidate={
 id:string;
 text:string;
 rect:TourRect;
 visible:boolean;
};
export type PeopleHighlightPick={name:string;id:string;rect:TourRect};
export const PEOPLE_HIGHLIGHT_LIMIT=5;
// Diacritic- and case-insensitive comparison: "Łukasz Żak" on screen
// matches "lukasz zak" from the server and vice versa. ł/đ/ø do not
// decompose under NFD, so they are mapped by hand.
export function normalizePeopleName(value:string):string{
 return value.toLowerCase()
  .replace(/ł/g,'l').replace(/đ/g,'d').replace(/ø/g,'o').replace(/ß/g,'ss')
  .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/[^a-z0-9а-яёіїєґ]+/gi,' ')
  .replace(/\s+/g,' ').trim();
}
function peopleNameMatches(candidateText:string,name:string):boolean{
 const text=' '+normalizePeopleName(candidateText)+' ';
 const wanted=normalizePeopleName(name);
 if(!wanted)return false;
 if(text.includes(' '+wanted+' '))return true;
 // Surname-first rows ("Kowalski Jan") still carry every name token.
 return wanted.split(' ').every(token=>token.length>1&&text.includes(' '+token+' '));
}
export function selectPeopleHighlights(
 candidates:PeopleCandidate[],
 names:string[],
 options:{limit?:number;maxArea?:number}={},
):{found:PeopleHighlightPick[];missing:string[]}{
 const limit=Math.max(0,options.limit??PEOPLE_HIGHLIGHT_LIMIT);
 const wanted:string[]=[];
 const seenNames=new Set<string>();
 for(const raw of names){
  const name=(raw??'').trim();
  const key=normalizePeopleName(name);
  if(!name||!key||seenNames.has(key))continue;
  seenNames.add(key);wanted.push(name);
 }
 const usable=candidates.filter(candidate=>candidate.visible
  &&candidate.rect.width>0&&candidate.rect.height>0
  &&(options.maxArea===undefined
   ||candidate.rect.width*candidate.rect.height<=options.maxArea));
 const found:PeopleHighlightPick[]=[];
 const missing:string[]=[];
 const usedIds=new Set<string>();
 const usedRects=new Set<string>();
 for(const name of wanted){
  if(found.length>=limit){missing.push(name);continue}
  const matches=usable
   .filter(candidate=>!usedIds.has(candidate.id)
    &&peopleNameMatches(candidate.text,name))
   .sort((a,b)=>(a.rect.width*a.rect.height)-(b.rect.width*b.rect.height)
    ||a.rect.top-b.rect.top||a.rect.left-b.rect.left);
  // Smallest wins, but never frame the exact same box twice (a card and
  // its wrapper can share geometry): take the next distinct box.
  const pick=matches.find(candidate=>{
   const key=[candidate.rect.top,candidate.rect.left,
    candidate.rect.width,candidate.rect.height]
    .map(value=>Math.round(value)).join(':');
   return !usedRects.has(key);
  });
  if(!pick){missing.push(name);continue}
  usedIds.add(pick.id);
  usedRects.add([pick.rect.top,pick.rect.left,pick.rect.width,pick.rect.height]
   .map(value=>Math.round(value)).join(':'));
  found.push({name,id:pick.id,rect:pick.rect});
 }
 return {found,missing};
}

export const PEOPLE_COPY={
 pl:{opening:(label:string)=>`Otwieram dział „${label}” i szukam osób…`,
  showing:(name:string,index:number,total:number)=>`Pokazuję: ${name} (${index} z ${total})`,
  shown:(names:string)=>`Podświetlono: ${names}`,
  notFound:(label:string,names:string)=>`Dział „${label}” jest otwarty, ale wiersza na ekranie nie znalazłem: ${names}. Nazwiska są w odpowiedzi asystenta.`,
  missingSome:(names:string)=>`Nie znalazłem na ekranie: ${names}`,
  openAssistant:'Otwórz asystenta',closeHighlight:'Zamknij podświetlenie',
  stopped:'Zatrzymano — podświetlenie zostaje, nic nie zostało wysłane.'},
 ru:{opening:(label:string)=>`Открываю раздел «${label}» и ищу людей…`,
  showing:(name:string,index:number,total:number)=>`Показываю: ${name} (${index} из ${total})`,
  shown:(names:string)=>`Подсвечено: ${names}`,
  notFound:(label:string,names:string)=>`Раздел «${label}» открыт, но строку на экране не нашёл: ${names}. Имена есть в ответе помощника.`,
  missingSome:(names:string)=>`Не нашёл на экране: ${names}`,
  openAssistant:'Открыть помощника',closeHighlight:'Закрыть подсветку',
  stopped:'Остановлено — подсветка остаётся, ничего не отправлено.'},
 uk:{opening:(label:string)=>`Відкриваю розділ «${label}» і шукаю людей…`,
  showing:(name:string,index:number,total:number)=>`Показую: ${name} (${index} з ${total})`,
  shown:(names:string)=>`Підсвічено: ${names}`,
  notFound:(label:string,names:string)=>`Розділ «${label}» відкрито, але рядка на екрані не знайшов: ${names}. Імена є у відповіді помічника.`,
  missingSome:(names:string)=>`Не знайшов на екрані: ${names}`,
  openAssistant:'Відкрити помічника',closeHighlight:'Закрити підсвітку',
  stopped:'Зупинено — підсвітка лишається, нічого не надіслано.'},
 en:{opening:(label:string)=>`Opening the “${label}” section and looking for the people…`,
  showing:(name:string,index:number,total:number)=>`Showing: ${name} (${index} of ${total})`,
  shown:(names:string)=>`Highlighted: ${names}`,
  notFound:(label:string,names:string)=>`The “${label}” section is open, but I did not find the row on screen: ${names}. The names are in the assistant’s reply.`,
  missingSome:(names:string)=>`Not found on screen: ${names}`,
  openAssistant:'Open assistant',closeHighlight:'Close highlight',
  stopped:'Stopped — the highlight stays, nothing was sent.'},
} as const;

// --- Payslips visible walk ------------------------------------------------
// Pressing a payslips step button (or typing the rate/deductions the
// assistant just asked for) walks the screen live while the server
// checks: «Учёт времени» (hours, timesheets, rates) first, then
// «Расчётные листки» (drafts, deductions). Stopping the walk sends
// nothing extra — the step itself was the user's own button press.
export const PAYSLIP_WALK_STEPS=[
 'rate-ask','deductions-ask','prepare','keep-rate','skip-deductions',
] as const;
export function isPayslipWalkStep(
 payload:Record<string,unknown>|null|undefined,
):boolean{
 return payload?.kind==='payslips'
  &&(PAYSLIP_WALK_STEPS as readonly string[]).includes(String(payload.step??''));
}
// After such a step the assistant asked for a typed answer: the next
// free-text message (a rate, deductions) walks the screen the same way.
export function payslipAskStep(
 payload:Record<string,unknown>|null|undefined,
):boolean{
 return payload?.kind==='payslips'
  &&(payload.step==='rate-ask'||payload.step==='deductions-ask');
}
// Does this reply need the panel back (typed input, a choice, or a
// confirmation), or may the assistant instead open the section itself
// and highlight the named people with just a plaque? A lone optional
// next-step button (prepare / keep-rate / skip-deductions / re-check)
// does not force the panel: the plaque reopens the assistant, where
// that button waits.
export type AssistantReplyAction={
 type:string;
 autoOpen?:boolean;
 payload?:Record<string,unknown>;
};
export function replyNeedsPanel(
 actions:AssistantReplyAction[]|null|undefined,
 quickReplies?:string[]|null,
):boolean{
 if(quickReplies?.length)return true;
 return (actions??[]).some(action=>{
  const step=action.payload?.kind==='payslips'
   ?String(action.payload.step??''):null;
  // Optional payslips next steps stay behind the plaque even when the
  // server types them as confirm buttons («Проверить снова» included).
  if(step!==null&&(PAYSLIP_WALK_STEPS as readonly string[]).includes(step)
   &&step!=='rate-ask'&&step!=='deductions-ask')return false;
  return action.type==='confirm'
   ||(step!==null&&['rate-ask','deductions-ask','worker','issue'].includes(step));
 });
}
export function autoOpenAction<T extends AssistantReplyAction>(
 actions:T[]|null|undefined,
):T|null{
 return (actions??[]).find(action=>action.type==='navigate'&&action.autoOpen)??null;
}
