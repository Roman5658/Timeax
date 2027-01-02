import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';

// Registration guidance shown before the email code is requested, plus the
// support exit on errors and the first-steps checklist for an empty cabinet.
const COPY={
 ru:{
  requirementsTitle:'Что понадобится',
  agency:['Почта, к которой у вас есть доступ: на неё придёт код подтверждения','NIP компании — 10 цифр из документов компании','Пароль не короче 12 символов: зададите его после подтверждения почты'],
  worker:['Почта, к которой у вас есть доступ: на неё придёт код подтверждения','Приглашение от агентства (код или ссылка) — или NIP агентства','По приглашению подключение сразу. По NIP агентство должно подтвердить заявку: до подтверждения часы записывать нельзя'],
  factory:['Почта, к которой у вас есть доступ: на неё придёт код подтверждения','NIP производства — 10 цифр, и название первой площадки','Пароль не короче 12 символов: зададите его после подтверждения почты'],
  roleNeeds:{agency:'Нужны NIP компании и пароль от 12 символов.',factory:'Нужны NIP производства и первая площадка.',worker:'Нужно приглашение или NIP агентства; по NIP — подтверждение агентства.'},
  wrongChoice:'Выбрали не тот тип аккаунта? Вернитесь и выберите другой — уже введённая почта не пострадает.',
  chooseOther:'Выбрать другой тип аккаунта',
  support:'Не получается? Написать в поддержку',
  passwordHint:'Не короче 12 символов.',
  inviteSaved:'Приглашение сохранено на этом устройстве. Подтвердите почту — затем сможете его использовать, даже после перезагрузки страницы.',
  removeInvite:'Убрать сохранённое приглашение',
  saveInvite:'Сохранить приглашение',
  accountantSaved:'Код сохранён на этом устройстве: войдите, и вы вернётесь сюда — код вводить заново не придётся.',
  checklistAgencyTitle:'Первые шаги',
  checklistAgency:['Пригласите первого работника или примите его заявку по NIP','Добавьте площадку или подключите производство, где работают ваши люди','Проверьте заявки работников — без подтверждения они не смогут записывать часы'],
  inviteWorker:'Пригласить работника',
  addSite:'Площадки и производства',
  checklistWorkerTitle:'Что делать дальше',
  checklistWorker:['Пока агентство не назначило вам площадку, записывать часы нельзя','Попросите агентство подтвердить заявку и назначить площадку','Если агентство уже подтвердило, а площадки нет — напишите ему или в поддержку'],
 },
 pl:{
  requirementsTitle:'Co będzie potrzebne',
  agency:['Adres e-mail, do którego masz dostęp: wyślemy na niego kod','NIP firmy — 10 cyfr z dokumentów firmy','Hasło co najmniej 12 znaków: ustawisz je po potwierdzeniu e-maila'],
  worker:['Adres e-mail, do którego masz dostęp: wyślemy na niego kod','Zaproszenie od agencji (kod lub link) albo NIP agencji','Z zaproszenia łączysz się od razu. Po NIP-ie agencja musi zatwierdzić zgłoszenie: do tego czasu nie zapiszesz godzin'],
  factory:['Adres e-mail, do którego masz dostęp: wyślemy na niego kod','NIP zakładu — 10 cyfr, oraz nazwa pierwszego miejsca pracy','Hasło co najmniej 12 znaków: ustawisz je po potwierdzeniu e-maila'],
  roleNeeds:{agency:'Potrzebne: NIP firmy i hasło od 12 znaków.',factory:'Potrzebne: NIP zakładu i pierwsze miejsce pracy.',worker:'Potrzebne: zaproszenie lub NIP agencji; po NIP-ie — zatwierdzenie agencji.'},
  wrongChoice:'Wybrałeś zły rodzaj konta? Wróć i wybierz inny — wpisany e-mail nie zginie.',
  chooseOther:'Wybierz inny rodzaj konta',
  support:'Nie działa? Napisz do wsparcia',
  passwordHint:'Co najmniej 12 znaków.',
  inviteSaved:'Zaproszenie zapisano na tym urządzeniu. Potwierdź e-mail, a potem skorzystasz z niego także po odświeżeniu strony.',
  removeInvite:'Usuń zapisane zaproszenie',
  saveInvite:'Zapisz zaproszenie',
  accountantSaved:'Kod zapisano na tym urządzeniu: zaloguj się, a wrócisz tutaj — nie trzeba wpisywać kodu ponownie.',
  checklistAgencyTitle:'Pierwsze kroki',
  checklistAgency:['Zaproś pierwszego pracownika lub przyjmij jego zgłoszenie po NIP-ie','Dodaj miejsce pracy lub podłącz zakład, w którym pracują Twoi ludzie','Sprawdź zgłoszenia pracowników — bez zatwierdzenia nie zapiszą godzin'],
  inviteWorker:'Zaproś pracownika',
  addSite:'Miejsca pracy i zakłady',
  checklistWorkerTitle:'Co dalej',
  checklistWorker:['Dopóki agencja nie przypisze Ci miejsca pracy, nie zapiszesz godzin','Poproś agencję o zatwierdzenie zgłoszenia i przypisanie miejsca pracy','Jeśli agencja już zatwierdziła, a miejsca pracy brak — napisz do niej lub do wsparcia'],
 },
 uk:{
  requirementsTitle:'Що знадобиться',
  agency:['Пошта, до якої у вас є доступ: на неї надійде код підтвердження','NIP компанії — 10 цифр із документів компанії','Пароль щонайменше 12 символів: задасте його після підтвердження пошти'],
  worker:['Пошта, до якої у вас є доступ: на неї надійде код підтвердження','Запрошення від агенції (код або посилання) — або NIP агенції','За запрошенням підключення одразу. За NIP агенція має підтвердити заявку: до підтвердження години записувати не можна'],
  factory:['Пошта, до якої у вас є доступ: на неї надійде код підтвердження','NIP виробництва — 10 цифр, і назва першого майданчика','Пароль щонайменше 12 символів: задасте його після підтвердження пошти'],
  roleNeeds:{agency:'Потрібні NIP компанії та пароль від 12 символів.',factory:'Потрібні NIP виробництва та перший майданчик.',worker:'Потрібне запрошення або NIP агенції; за NIP — підтвердження агенції.'},
  wrongChoice:'Обрали не той тип облікового запису? Поверніться й оберіть інший — уже введена пошта не постраждає.',
  chooseOther:'Обрати інший тип облікового запису',
  support:'Не виходить? Написати в підтримку',
  passwordHint:'Щонайменше 12 символів.',
  inviteSaved:'Запрошення збережено на цьому пристрої. Підтвердьте пошту — потім зможете скористатися ним навіть після перезавантаження сторінки.',
  removeInvite:'Прибрати збережене запрошення',
  saveInvite:'Зберегти запрошення',
  accountantSaved:'Код збережено на цьому пристрої: увійдіть, і ви повернетеся сюди — код вводити знову не доведеться.',
  checklistAgencyTitle:'Перші кроки',
  checklistAgency:['Запросіть першого працівника або прийміть його заявку за NIP','Додайте майданчик або підключіть виробництво, де працюють ваші люди','Перевірте заявки працівників — без підтвердження вони не зможуть записувати години'],
  inviteWorker:'Запросити працівника',
  addSite:'Майданчики та виробництва',
  checklistWorkerTitle:'Що робити далі',
  checklistWorker:['Поки агенція не призначила вам майданчик, записувати години не можна','Попросіть агенцію підтвердити заявку та призначити майданчик','Якщо агенція вже підтвердила, а майданчика немає — напишіть їй або в підтримку'],
 },
 en:{
  requirementsTitle:"What you'll need",
  agency:['An email address you can open: we send the confirmation code there','The company NIP — 10 digits from the company documents','A password of at least 12 characters, set after email confirmation'],
  worker:['An email address you can open: we send the confirmation code there','An invitation from the agency (code or link) — or the agency NIP','An invitation connects you right away. With a NIP the agency must approve your application first: hours cannot be recorded until then'],
  factory:['An email address you can open: we send the confirmation code there','The production site NIP — 10 digits, and the name of the first site','A password of at least 12 characters, set after email confirmation'],
  roleNeeds:{agency:'You need the company NIP and a 12+ character password.',factory:'You need the site NIP and a first worksite.',worker:'You need an invitation or the agency NIP; a NIP needs agency approval.'},
  wrongChoice:'Picked the wrong account type? Go back and choose another — the email you entered stays.',
  chooseOther:'Choose a different account type',
  support:'Stuck? Contact support',
  passwordHint:'At least 12 characters.',
  inviteSaved:'The invitation is saved on this device. Confirm your email, then you can use it even after reloading the page.',
  removeInvite:'Remove the saved invitation',
  saveInvite:'Save invitation',
  accountantSaved:'The code is saved on this device: sign in and you will come back here without entering it again.',
  checklistAgencyTitle:'First steps',
  checklistAgency:['Invite your first worker or accept their application by NIP','Add a worksite or connect the production site where your people work','Check worker applications — without approval they cannot record hours'],
  inviteWorker:'Invite a worker',
  addSite:'Worksites and production sites',
  checklistWorkerTitle:'What to do next',
  checklistWorker:['Hours cannot be recorded until the agency assigns you a worksite','Ask the agency to approve your application and assign a worksite','If the agency already approved you but there is no worksite, message them or support'],
 },
} as const;
export type RegistrationRole='agency'|'worker'|'factory';
export function registrationHelpCopy(language:string|undefined){
 const lang=(language??'en').toLowerCase().split('-')[0] as keyof typeof COPY;
 return COPY[lang]??COPY.en;
}
function useCopy(){const {i18n}=useTranslation();return registrationHelpCopy(i18n.resolvedLanguage)}

export function RequirementsNote({kind}:{kind:RegistrationRole}){
 const copy=useCopy();
 return <section className="notice-box" aria-label={copy.requirementsTitle}>
  <strong>{copy.requirementsTitle}</strong>
  <ul>{copy[kind].map(item=><li key={item}>{item}</li>)}</ul>
 </section>;
}
export function SupportLink(){
 const copy=useCopy();
 return <p className="muted-copy"><Link to="/support">{copy.support}</Link></p>;
}
export function WrongRoleLink(){
 const copy=useCopy();
 return <p className="muted-copy">{copy.wrongChoice} <Link to="/register">{copy.chooseOther}</Link></p>;
}
export function FirstStepsChecklist({kind,workersHref,setupHref}:{kind:'agency'|'worker';workersHref?:string;setupHref?:string}){
 const copy=useCopy();
 const steps=kind==='agency'?copy.checklistAgency:copy.checklistWorker;
 return <section className="dashboard-panel" aria-label={kind==='agency'?copy.checklistAgencyTitle:copy.checklistWorkerTitle}>
  <div className="panel-heading"><h2>{kind==='agency'?copy.checklistAgencyTitle:copy.checklistWorkerTitle}</h2></div>
  <ol>{steps.map(step=><li key={step}>{step}</li>)}</ol>
  {kind==='agency'&&<div className="form-actions">
   {workersHref&&<Link className="button button--primary" to={workersHref}>{copy.inviteWorker}</Link>}
   {setupHref&&<Link className="button button--outline" to={setupHref}>{copy.addSite}</Link>}
  </div>}
  {kind==='worker'&&<SupportLink/>}
 </section>;
}
