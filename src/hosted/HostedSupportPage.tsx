import {Link} from "react-router-dom";
import {useTranslation} from "react-i18next";
import {PublicFooter,PublicHeader} from "../components/PublicExperience";
import {hostedSupportEmail} from "../shared/legal/hosted-operator";

const copy={
 pl:{lead:"Napisz do nas, jeśli nie możesz się zalogować lub coś nie działa w Timeax.",cta:"Napisz do pomocy technicznej",subject:"Timeax: pomoc techniczna",fields:["Typ konta:","Co się stało:","Kiedy i na jakim urządzeniu:"],privacy:"Nie wysyłaj haseł, kodów logowania ani dokumentów pracowników. Jeśli dołączasz zrzut ekranu, zasłoń dane innych osób."},
 ru:{lead:"Напиши нам, если не получается войти или что-то не работает в Timeax.",cta:"Написать в техподдержку",subject:"Timeax: техническая поддержка",fields:["Тип аккаунта:","Что произошло:","Когда и на каком устройстве:"],privacy:"Не отправляй пароли, коды входа и документы работников. Если прикладываешь скриншот, закрой данные других людей."},
 uk:{lead:"Напиши нам, якщо не вдається увійти або щось не працює в Timeax.",cta:"Написати до техпідтримки",subject:"Timeax: технічна підтримка",fields:["Тип облікового запису:","Що сталося:","Коли і на якому пристрої:"],privacy:"Не надсилай паролі, коди входу та документи працівників. Якщо додаєш знімок екрана, приховай дані інших людей."},
 en:{lead:"Email us if you can't sign in or something isn't working in Timeax.",cta:"Email technical support",subject:"Timeax: technical support",fields:["Account type:","What happened:","When it happened and which device you used:"],privacy:"Do not send passwords, sign-in codes or worker documents. Hide other people's information in any screenshot you attach."},
};

const quoteCopy={
 pl:{lead:"Podaj nazwę firmy i liczbę potrzebnych miejsc.",cta:"Napisz w sprawie oferty",subject:"Timeax: indywidualna oferta",fields:["Nazwa firmy:","Liczba potrzebnych miejsc:"]},
 ru:{lead:"Укажи название компании и сколько рабочих мест нужно.",cta:"Написать по тарифу",subject:"Timeax: индивидуальный тариф",fields:["Название компании:","Количество рабочих мест:"]},
 uk:{lead:"Укажи назву компанії та кількість потрібних місць.",cta:"Написати щодо тарифу",subject:"Timeax: індивідуальний тариф",fields:["Назва компанії:","Кількість потрібних місць:"]},
 en:{lead:"Include your company name and the number of seats you need.",cta:"Email about pricing",subject:"Timeax: custom pricing",fields:["Company name:","Number of seats needed:"]},
};

const nfcHelp={
 "pl": [
  "Jak Timeax używa NFC",
  "Zbliżenie telefonu do znacznika Timeax nie uruchamia płatności. Telefon odczytuje link z identyfikatorem przypisania znacznika i zmiennym kodem weryfikacyjnym. Timeax rozpoznaje zalogowanego pracownika i jego przypisanie do zakładu. Czas zapisuje po wybraniu rozpoczęcia lub zakończenia zmiany. Przy tym odczycie Timeax nie pobiera danych karty płatniczej, portfela mobilnego ani GPS.",
  "Brak rejestracji końca zmiany",
  "Napisz w Timeax do agencji lub brygadzisty. Podaj datę, zakład, rzeczywiste godziny i przyczynę, np. „06:00–14:00, telefon się rozładował”. Nie zatwierdzaj kolejnego przyłożenia telefonu jako końca poprzedniej zmiany, jeśli godzina się nie zgadza."
 ],
 "ru": [
  "Как Timeax использует NFC",
  "Касание метки Timeax не запускает платёж и не списывает деньги. Телефон читает ссылку с идентификатором привязки метки и меняющимся кодом проверки. Timeax определяет работника по его аккаунту и назначению на площадку. Время записывается после нажатия «Начать смену» или «Завершить смену». При отметке Timeax не читает данные банковской карты, мобильного кошелька или GPS.",
  "Если пропустил отметку об окончании",
  "Напиши агентству или руководителю в Timeax. Укажи дату, площадку, фактическое время и причину: например, «06:00–14:00, телефон разрядился». Не подтверждай новое касание как конец прошлой смены, если время не совпадает."
 ],
 "uk": [
  "Як Timeax використовує NFC",
  "Дотик до мітки Timeax не запускає платіж. Телефон читає посилання з ідентифікатором прив’язки мітки та змінним кодом перевірки. Timeax визначає працівника за обліковим записом і призначенням на майданчик. Час записується після вибору початку або закінчення зміни. Під час відмітки Timeax не читає дані банківської картки, мобільного гаманця чи GPS.",
  "Якщо пропущено відмітку про закінчення",
  "Напиши агенції або керівнику в Timeax. Вкажи дату, майданчик, фактичний час і причину, наприклад: «06:00–14:00, телефон розрядився». Не підтверджуй новий дотик як кінець попередньої зміни, якщо час не збігається."
 ],
 "en": [
  "How Timeax uses NFC",
  "Tapping a Timeax tag does not trigger a payment. Your phone reads a link with a tag assignment identifier and a changing verification code. Timeax uses your signed-in account and worksite assignment. It records the time when you select Start shift or End shift. Timeax does not read bank card data, your mobile wallet or GPS when you clock in or out.",
  "If you missed a clock-out",
  "Message your agency or foreman in Timeax. Include the date, site, actual hours and reason, such as “06:00–14:00, my phone ran out of power”. Do not confirm another tap as the end of the earlier shift if the time is wrong."
 ]
} as const;

export function HostedSupportContent({context='support'}:{context?:'support'|'quote'}={}){
 const {i18n,t}=useTranslation();
 const lang=(i18n.resolvedLanguage??"pl").toLowerCase().split("-")[0];
 const key=lang==="pl"||lang==="ru"||lang==="uk"?lang:"en";
 const c=copy[key],contact=context==='quote'?quoteCopy[key]:c;
 const nfc=nfcHelp[lang as keyof typeof nfcHelp]??nfcHelp.en;
 const href="mailto:"+hostedSupportEmail+"?subject="+encodeURIComponent(contact.subject)+"&body="+encodeURIComponent(contact.fields.join("\r\n\r\n"));
 return <>
  <p>{contact.lead}</p>
  {context==='support'&&<section id="nfc" aria-labelledby="nfc-help-heading">
   <h2 id="nfc-help-heading">{nfc[0]}</h2>
   <p>{nfc[1]}</p>
   <h3>{nfc[2]}</h3>
   <p>{nfc[3]}</p>
  </section>}
  {context==='support'&&<ul>{contact.fields.map(field=><li key={field}>{field.replace(/:$/,"")}</li>)}</ul>}
  <p>{c.privacy}</p>
  <p><a className="button button--primary" href={href}>{contact.cta}</a></p>
  {context==='support'&&<p><a href={href}>{hostedSupportEmail}</a> · <Link to="/privacy">{t("hostedPrivacy.link")}</Link></p>}
 </>;
}

export function HostedSupportPage(){
 const {t}=useTranslation();
 return <div className="public-experience">
  <PublicHeader showAuthActions={false}/>
  <main className="public-section public-policy">
   <h1>{t("common.support")}</h1>
   <HostedSupportContent/>
  </main>
  <PublicFooter/>
 </div>;
}
