import {SubscriptionCatalog} from './SubscriptionCatalog';
import {useId,useRef,useState} from 'react';
import {billingSettingsCopy} from './billing-settings-copy';
import './subscription-dialog.css';
import {useTranslation} from 'react-i18next';

const copy={
 pl:{title:'Abonament',status:'Płatności jeszcze nie są włączone',access:'Dostęp do obecnego obszaru pracy pozostaje bez zmian.',agency:'Limit agencji obejmuje jej pracowników niezależnie od zakładu.',factory:'Limit zakładu obejmuje tylko własnych pracowników. Pracownicy agencji nie zajmują miejsc.',trial:'Planowane: 14 dni próby od pierwszej rejestracji, bez karty.',grace:'Po okresie abonamentu: 3 dni na przedłużenie, a następnie tylko archiwum. Te ograniczenia nie są jeszcze włączone.'},
 ru:{title:'Подписка',status:'Оплата пока не подключена',access:'Доступ к текущему рабочему кабинету не меняется.',agency:'В лимит входят сотрудники агентства на всех его производствах.',factory:'В лимит завода входят только свои сотрудники. Работники от агентств не занимают места.',trial:'Запланировано: 14 бесплатных дней при первой регистрации, без карты.',grace:'После подписки: 3 дня на продление, затем только архив. Эти ограничения пока не включены.'},
 uk:{title:'Підписка',status:'Оплату ще не підключено',access:'Доступ до поточного робочого кабінету залишається без змін.',agency:'До ліміту входять працівники агенції на всіх її виробництвах.',factory:'До ліміту заводу входять лише власні працівники. Працівники від агенцій не займають місця.',trial:'Заплановано: 14 днів пробного періоду після першої реєстрації, без картки.',grace:'Після підписки: 3 дні на продовження, потім лише архів. Ці обмеження ще не діють.'},
 en:{title:'Subscription',status:'Payments are not enabled yet',access:'Access to your current workspace is unchanged.',agency:'The agency limit covers its workers across all worksites.',factory:'The factory limit covers its own workers only. Agency workers do not use factory seats.',trial:'Planned: 14 free days from first registration without a card.',grace:'After expiry: three days to renew, then archive-only access. These restrictions are not enabled yet.'}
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
 return {lang,c:hostedSubscriptionCopy(lang),labels:cardLabels[lang as keyof typeof cardLabels]??cardLabels.en};
}
export function SubscriptionSummary({kind,used,organizationId,settingsHref}:{kind:'agency'|'factory';used:number|null;organizationId:string;settingsHref:string}){
 const {c,labels}=useLabels(),id=useId();
 return <section className="dashboard-panel agency-subscription-preview" aria-labelledby={id+'-summary'}>
  <div className="panel-heading"><h2 id={id+'-summary'}>{c.title}</h2><span className="status-pill status-pill--pending">{labels.noPlan}</span></div>
  <div className="monthly-summary-grid">
   <div><span>{kind==='factory'?labels.factoryUsed:labels.used}</span><strong>{used??'—'}</strong></div>
   <div><span>{labels.free}</span><strong aria-label={labels.noPlan}>—</strong></div>
  </div>
  <p className="muted-copy">{c[kind]}</p>
  <SubscriptionLauncher organizationId={organizationId} settingsHref={settingsHref}/>
 </section>;
}
export function SubscriptionPreview({kind,organizationId,settingsHref}:{kind:'agency'|'factory';organizationId:string;settingsHref:string}){
 const {c,labels,lang}=useLabels(),id=useId(),b=billingSettingsCopy(lang);
 return <section className="dashboard-panel" aria-labelledby={id+'-status'}>
  <div className="panel-heading"><h2 id={id+'-status'}>{c.title}</h2></div>
  <p><strong>{c.status}</strong></p><p>{c.access}</p><p>{c[kind]}</p>
  <SubscriptionLauncher organizationId={organizationId} settingsHref={settingsHref}/>
  <ul><li>{c.trial}</li><li>{c.grace}</li></ul>
  <p className="muted-copy">{labels.reason}</p>
  <section><h3>{b.history}</h3><p>{b.empty}</p></section>
 </section>;
}

export function SubscriptionLauncher({organizationId,settingsHref}:{organizationId:string;settingsHref:string}){
 const {c,lang,labels}=useLabels(),b=billingSettingsCopy(lang),id=useId();
 const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null),[opened,setOpened]=useState(false);
 const close=()=>dialog.current?.close();
 return <>
  <button type="button" className="button button--primary button--small" aria-haspopup="dialog" ref={trigger}
   onClick={()=>{const el=dialog.current;if(el&&!el.open){el.showModal();setOpened(true)}}}>{labels.activate}</button>
  <dialog ref={dialog} className="timeax-subscription-dialog" aria-labelledby={id}
   onClose={event=>{if(event.target===event.currentTarget){setOpened(false);trigger.current?.focus()}}}
   onClick={e=>{if(e.target===e.currentTarget)close()}}>
   <div className="timeax-subscription-sheet">
    <header><h2 id={id}>{c.title}</h2><button type="button" className="button button--outline button--small" onClick={close}>{b.modalClose}</button></header>
    <p>{c.status}</p>
    {opened&&<SubscriptionCatalog lang={lang} organizationId={organizationId} settingsHref={settingsHref}/>}
   </div>
  </dialog>
 </>;
}
