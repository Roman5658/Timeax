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

export function HostedSupportContent(){
 const {i18n,t}=useTranslation();
 const lang=(i18n.resolvedLanguage??"pl").toLowerCase().split("-")[0];
 const c=lang==="pl"||lang==="ru"||lang==="uk"?copy[lang]:copy.en;
 const href="mailto:"+hostedSupportEmail+"?subject="+encodeURIComponent(c.subject)+"&body="+encodeURIComponent(c.fields.join("\r\n\r\n"));
 return <>
  <p>{c.lead}</p>
  <ul>{c.fields.map(field=><li key={field}>{field.replace(/:$/,"")}</li>)}</ul>
  <p>{c.privacy}</p>
  <p><a className="button button--primary" href={href}>{c.cta}</a></p>
  <p><a href={href}>{hostedSupportEmail}</a> · <Link to="/privacy">{t("hostedPrivacy.link")}</Link></p>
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
