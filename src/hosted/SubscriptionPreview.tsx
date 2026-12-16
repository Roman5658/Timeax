import {SubscriptionPackages} from './SubscriptionPackages';
import {InvoiceCheckoutEmail,type InvoiceEmailChoice} from '../modules/subscriptions/InvoiceCheckoutEmail';
import {companyEmailCopy} from './company-email-copy';
import {useId} from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';

const copy={
 pl:{title:'Abonament',status:'Płatności jeszcze nie są włączone',access:'Dostęp do obecnego obszaru pracy pozostaje bez zmian.',agency:'Limit agencji obejmuje jej pracowników niezależnie od zakładu.',factory:'Limit zakładu obejmuje tylko własnych pracowników. Pracownicy agencji nie zajmują miejsc.',trial:'Planowane: 7 dni próby od pierwszej rejestracji, bez karty.',grace:'Po okresie abonamentu: 3 dni na przedłużenie, a następnie tylko archiwum. Te ograniczenia nie są jeszcze włączone.'},
 ru:{title:'Подписка',status:'Оплата пока не подключена',access:'Доступ к текущему рабочему кабинету не меняется.',agency:'В лимит входят сотрудники агентства на всех его производствах.',factory:'В лимит завода входят только свои сотрудники. Работники от агентств не занимают места.',trial:'Запланировано: 7 бесплатных дней при первой регистрации, без карты.',grace:'После подписки: 3 дня на продление, затем только архив. Эти ограничения пока не включены.'},
 uk:{title:'Підписка',status:'Оплату ще не підключено',access:'Доступ до поточного робочого кабінету залишається без змін.',agency:'До ліміту входять працівники агенції на всіх її виробництвах.',factory:'До ліміту заводу входять лише власні працівники. Працівники від агенцій не займають місця.',trial:'Заплановано: 7 днів пробного періоду після першої реєстрації, без картки.',grace:'Після підписки: 3 дні на продовження, потім лише архів. Ці обмеження ще не діють.'},
 en:{title:'Subscription',status:'Payments are not enabled yet',access:'Access to your current workspace is unchanged.',agency:'The agency limit covers its workers across all worksites.',factory:'The factory limit covers its own workers only. Agency workers do not use factory seats.',trial:'Planned: seven free days from first registration without a card.',grace:'After expiry: three days to renew, then archive-only access. These restrictions are not enabled yet.'}
};
export function hostedSubscriptionCopy(language?:string){
 const lang=(language??'pl').split('-')[0];
 return copy[lang as keyof typeof copy]??copy.en;
}
const cardLabels={
 pl:{used:'Aktywni pracownicy',factoryUsed:'Własni przypisani pracownicy',free:'Wolne miejsca',noPlan:'Brak aktywnego planu',activate:'Aktywuj abonament',reason:'Aktywacja będzie dostępna po uruchomieniu płatności.'},
 ru:{used:'Активные работники',factoryUsed:'Свои назначенные работники',free:'Свободные места',noPlan:'Тариф не активирован',activate:'Активировать подписку',reason:'Активация станет доступна после подключения оплаты.'},
 uk:{used:'Активні працівники',factoryUsed:'Власні призначені працівники',free:'Вільні місця',noPlan:'Тариф не активовано',activate:'Активувати підписку',reason:'Активація стане доступною після підключення оплати.'},
 en:{used:'Active workers',factoryUsed:'Own assigned workers',free:'Free seats',noPlan:'No active plan',activate:'Activate subscription',reason:'Activation will be available once payments are enabled.'}
};
function useLabels(){
 const {i18n}=useTranslation(),lang=(i18n.resolvedLanguage??'pl').split('-')[0];
 return {c:hostedSubscriptionCopy(lang),labels:cardLabels[lang as keyof typeof cardLabels]??cardLabels.en};
}
export function SubscriptionSummary({kind,used,href}:{kind:'agency'|'factory';used:number|null;href:string}){
 const {c,labels}=useLabels(),id=useId();
 return <section className="dashboard-panel agency-subscription-preview" aria-labelledby={id+'-summary'}>
  <div className="panel-heading"><h2 id={id+'-summary'}>{c.title}</h2><span className="status-pill status-pill--pending">{labels.noPlan}</span></div>
  <div className="monthly-summary-grid">
   <div><span>{kind==='factory'?labels.factoryUsed:labels.used}</span><strong>{used??'—'}</strong></div>
   <div><span>{labels.free}</span><strong aria-label={labels.noPlan}>—</strong></div>
  </div>
  <p className="muted-copy">{c[kind]}</p>
  <Link className="button button--primary button--small" to={href}>{labels.activate}</Link>
 </section>;
}
export function SubscriptionPreview({kind,organizationId,beginCheckout}:{kind:'agency'|'factory';organizationId?:string;beginCheckout?:(details:InvoiceEmailChoice)=>Promise<void>}){
 const {c,labels}=useLabels(),id=useId();
 const {i18n}=useTranslation(),contact=companyEmailCopy(i18n.resolvedLanguage);
 if(beginCheckout)return <section className="dashboard-panel" aria-labelledby={id+'-status'}><h2 id={id+'-status'}>{c.title}</h2><InvoiceCheckoutEmail beginCheckout={beginCheckout}/></section>;
 return <section className="dashboard-panel" aria-labelledby={id+'-status'}>
  <div className="panel-heading"><h2 id={id+'-status'}>{c.status}</h2></div>
  <p>{c.access}</p><p>{c[kind]}</p>
  {organizationId&&<SubscriptionPackages key={organizationId} organizationId={organizationId} lang={(i18n.resolvedLanguage??'pl').split('-')[0]}/>}
  {kind==='agency'&&<ul><li>{c.trial}</li><li>{c.grace}</li></ul>}
  <p id={id+'-activation'} className="muted-copy">{labels.reason}</p>
  <p className="muted-copy">{contact.inactive}</p>
  <button type="button" className="button button--primary" disabled aria-describedby={id+'-activation'}>{labels.activate}</button>
 </section>;
}
