import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Sparkles,X} from 'lucide-react';
import '../styles/auth-assistant.css';

// Assistant before the cabinet: login, registration and password reset.
// Local deterministic help only — it never reads form fields, never asks
// for a password or an email code, and has no access to account data.
const COPY={
 pl:{open:'Pomoc',title:'Asystent Timeax',close:'Zamknij',
  intro:'Pomogę przy wejściu i rejestracji. Nie podawaj mi hasła ani kodu z e-maila — nikomu ich nie podawaj.',
  q:{what:'Co wpisać?',code:'Kod nie przychodzi',error:'Błąd wejścia',slow:'Długo się ładuje',report:'Zgłosić problem'},
  a:{what:'Wpisz swój adres e-mail. Jeśli masz konto, wybierz wejście; jeśli nie — rejestrację. Kod z e-maila wpisuje się tylko w polu na tej stronie.',
   code:'Sprawdź spam i folder „Oferty”. Poczekaj minutę i wyślij kod ponownie przyciskiem na stronie. Kod działa krótko — wpisz najnowszy.',
   error:'Sprawdź adres e-mail i czy używasz najnowszego kodu. Jeśli sesja wygasła, wejdź ponownie. Hasła nie wysyłaj nikomu, także mnie.',
   slow:'Serwer może się budzić po przerwie — poczekaj do minuty, nie odświeżaj co kilka sekund. Jeśli po minucie nic się nie dzieje, sprawdź internet i spróbuj ponownie.',
   report:'Opisz problem swoimi słowami i wyślij do wsparcia Timeax z tej strony pomocy w aplikacji. Nie dołączaj hasła ani kodu.'}},
 ru:{open:'Помощь',title:'Помощник Timeax',close:'Закрыть',
  intro:'Помогу со входом и регистрацией. Не сообщайте мне пароль или код с почты — никому их не сообщайте.',
  q:{what:'Что вводить?',code:'Код не приходит',error:'Ошибка входа',slow:'Долго загружается',report:'Сообщить о проблеме'},
  a:{what:'Введите свою почту. Если аккаунт есть — вход, если нет — регистрация. Код с почты вводится только в поле на этой странице.',
   code:'Проверьте спам и папку «Промоакции». Подождите минуту и отправьте код повторно кнопкой на странице. Код действует недолго — вводите самый новый.',
   error:'Проверьте почту и что вводите самый новый код. Если сессия закончилась, войдите снова. Пароль никому не отправляйте, в том числе мне.',
   slow:'Сервер может просыпаться после паузы — подождите до минуты, не обновляйте каждые несколько секунд. Если через минуту ничего, проверьте интернет и попробуйте снова.',
   report:'Опишите проблему своими словами и отправьте в поддержку Timeax со страницы помощи в приложении. Пароль и код не прикладывайте.'}},
 uk:{open:'Допомога',title:'Помічник Timeax',close:'Закрити',
  intro:'Допоможу зі входом і реєстрацією. Не повідомляйте мені пароль або код з пошти — нікому їх не повідомляйте.',
  q:{what:'Що вводити?',code:'Код не приходить',error:'Помилка входу',slow:'Довго завантажується',report:'Повідомити про проблему'},
  a:{what:'Введіть свою пошту. Якщо обліковий запис є — вхід, якщо ні — реєстрація. Код з пошти вводиться лише в поле на цій сторінці.',
   code:'Перевірте спам і папку «Промоакції». Зачекайте хвилину й надішліть код повторно кнопкою на сторінці. Код діє недовго — вводьте найновіший.',
   error:'Перевірте пошту і що вводите найновіший код. Якщо сесія завершилася, увійдіть знову. Пароль нікому не надсилайте, зокрема мені.',
   slow:'Сервер може прокидатися після паузи — зачекайте до хвилини, не оновлюйте щокілька секунд. Якщо за хвилину нічого, перевірте інтернет і спробуйте знову.',
   report:'Опишіть проблему своїми словами й надішліть у підтримку Timeax зі сторінки допомоги в застосунку. Пароль і код не додавайте.'}},
 en:{open:'Help',title:'Timeax assistant',close:'Close',
  intro:'I can help with sign-in and registration. Never tell me your password or email code — never tell anyone.',
  q:{what:'What do I enter?',code:'Code not arriving',error:'Sign-in error',slow:'Loading for long',report:'Report a problem'},
  a:{what:'Enter your email. If you have an account, sign in; if not, register. The email code goes only into the field on this page.',
   code:'Check spam and promotions. Wait a minute and resend the code with the button on the page. Codes expire quickly — enter the newest one.',
   error:'Check the email and that you enter the newest code. If the session expired, sign in again. Never send your password to anyone, including me.',
   slow:'The server may be waking after a pause — wait up to a minute instead of refreshing every few seconds. If nothing happens after a minute, check your connection and try again.',
   report:'Describe the problem in your own words and send it to Timeax support from the help page in the app. Do not attach your password or code.'}},
} as const;
type Lang=keyof typeof COPY;
type Topic=keyof typeof COPY.pl.q;

export function AuthAssistant(){
 const {i18n}=useTranslation();
 const lang:Lang=(['pl','ru','uk','en'] as const).includes(i18n.resolvedLanguage as Lang)
  ?i18n.resolvedLanguage as Lang:'pl';
 const copy=COPY[lang];
 const [open,setOpen]=useState(false);
 const [topic,setTopic]=useState<Topic|null>(null);
 useEffect(()=>{
  if(!open)return;
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false)};
  window.addEventListener('keydown',onKey);
  return()=>window.removeEventListener('keydown',onKey);
 },[open]);
 if(!open)return <button type="button" className="auth-assistant-fab" onClick={()=>setOpen(true)}>
  <Sparkles size={18}/><span>{copy.open}</span></button>;
 return <section className="auth-assistant-panel" aria-label={copy.title}>
  <header><strong><Sparkles size={16}/> {copy.title}</strong>
   <button type="button" onClick={()=>setOpen(false)}>{copy.close} <X size={15}/></button></header>
  <p>{copy.intro}</p>
  <div className="auth-assistant-questions">
   {(Object.keys(copy.q) as Topic[]).map(key=>
    <button key={key} type="button" aria-pressed={topic===key}
     onClick={()=>setTopic(key)}>{copy.q[key]}</button>)}
  </div>
  {topic&&<p role="status">{copy.a[topic]}</p>}
 </section>;
}
