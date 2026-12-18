import {SubscriptionCatalog} from './SubscriptionCatalog';
import {useId,useRef,useState} from 'react';
import {billingSettingsCopy} from './billing-settings-copy';
import './subscription-dialog.css';
import {useTranslation} from 'react-i18next';

const copy={
 pl:{title:'Abonament',agency:'Limit agencji obejmuje jej pracowników niezależnie od zakładu.',factory:'Limit zakładu obejmuje tylko własnych pracowników. Pracownicy agencji nie zajmują miejsc.'},
 ru:{title:'Подписка',agency:'В лимит входят сотрудники агентства на всех его производствах.',factory:'В лимит завода входят только свои сотрудники. Работники от агентств не занимают места.'},
 uk:{title:'Підписка',agency:'До ліміту входять працівники агенції на всіх її виробництвах.',factory:'До ліміту заводу входять лише власні працівники. Працівники від агенцій не займають місця.'},
 en:{title:'Subscription',agency:'The agency limit covers its workers across all worksites.',factory:'The factory limit covers its own workers only. Agency workers do not use factory seats.'}
};
export function hostedSubscriptionCopy(language?:string){
 const lang=(language??'pl').split('-')[0];
 return copy[lang as keyof typeof copy]??copy.en;
}
const cardLabels={
 pl:{used:'Aktywni pracownicy',factoryUsed:'Własni przypisani pracownicy',free:'Wolne miejsca',noPlan:'Brak aktywnego planu',empty:'Nie wystawiono jeszcze faktur.',activate:'Wybierz abonament'},
 ru:{used:'Активные работники',factoryUsed:'Свои назначенные работники',free:'Свободные места',noPlan:'Тариф не активирован',empty:'Фактур пока нет.',activate:'Выбрать подписку'},
 uk:{used:'Активні працівники',factoryUsed:'Власні призначені працівники',free:'Вільні місця',noPlan:'Тариф не активовано',empty:'Рахунків ще немає.',activate:'Обрати підписку'},
 en:{used:'Active workers',factoryUsed:'Own assigned workers',free:'Free seats',noPlan:'No active plan',empty:'No invoices yet.',activate:'Choose subscription'}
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
 const {c,lang,labels}=useLabels(),id=useId(),b=billingSettingsCopy(lang);
 return <section className="dashboard-panel" aria-labelledby={id+'-status'}>
  <div className="panel-heading"><h2 id={id+'-status'}>{c.title}</h2></div>
  <p>{c[kind]}</p>
  <SubscriptionLauncher organizationId={organizationId} settingsHref={settingsHref}/>
  <section><h3>{b.history}</h3><p>{labels.empty}</p></section>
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
    {opened&&<SubscriptionCatalog lang={lang} organizationId={organizationId} settingsHref={settingsHref}/>}
   </div>
  </dialog>
 </>;
}
