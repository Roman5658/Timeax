import {factoryOwnSeatEstimate} from '../modules/subscriptions/domain/factory-seat-estimate.mjs';
import {factoryCall,parseSetupContext} from './factory-enrollment';
import {DisableSubscriptionRenewal,SubscriptionBillingNotice} from './SubscriptionBillingControls';
import type {BillingManagementSnapshot} from '../modules/subscriptions/domain/billing-management.mjs';
import {capacityAgainstRoster} from '../modules/subscriptions/domain/package-pricing';
import {requestSubscriptionPromo,subscriptionPromoAvailable} from '../modules/subscriptions/domain/promo-quote';
import type {CheckoutPaymentAdapter} from './SubscriptionCheckoutPreview';
import {SubscriptionCatalog} from './SubscriptionCatalog';
import {useEffect,useId,useRef,useState} from 'react';
import './subscription-dialog.css';
import {useMemberNames} from './MemberNames';
import {useTranslation} from 'react-i18next';

const copy={
 pl:{title:'Abonament'},
 ru:{title:'Подписка'},
 uk:{title:'Підписка'},
 en:{title:'Subscription'}
};
export function hostedSubscriptionCopy(language?:string){
 const lang=(language??'pl').split('-')[0];
 return copy[lang as keyof typeof copy]??copy.en;
}
type PaymentForSeats=(baseSeats:number,extras:number)=>CheckoutPaymentAdapter|undefined;
const cardLabels={
 pl:{used:'Aktywni pracownicy',free:'Wolne miejsca',noPlan:'Brak aktywnego pakietu',unknown:'Brak danych o liczbie miejsc',factoryUsed:'Własni przypisani pracownicy',activate:'Wybierz abonament'},
 ru:{used:'Активные работники',free:'Свободные места',noPlan:'Тариф не активирован',unknown:'Количество мест недоступно',factoryUsed:'Свои назначенные работники',activate:'Выбрать подписку'},
 uk:{used:'Активні працівники',free:'Вільні місця',noPlan:'Тариф не активовано',unknown:'Кількість місць недоступна',factoryUsed:'Власні призначені працівники',activate:'Обрати підписку'},
 en:{used:'Active workers',free:'Available seats',noPlan:'No active plan',unknown:'Seat count unavailable',factoryUsed:'Own assigned workers',activate:'Choose subscription'}
};
function useLabels(){
 const {i18n}=useTranslation(),lang=(i18n.resolvedLanguage??'pl').split('-')[0];
 return {lang,c:hostedSubscriptionCopy(lang),labels:cardLabels[lang as keyof typeof cardLabels]??cardLabels.en};
}
export function SubscriptionSummary({kind,used,organizationId,confirmedSeatLimit=null,billing,cancelRenewal,paymentForSeats}:{
 kind:'agency'|'factory';used:number|null;organizationId:string;
 // Only an active entitlement can supply this limit, not a catalog selection or an unaccepted offer.
 confirmedSeatLimit?:number|null;billing?:BillingManagementSnapshot;cancelRenewal?:()=>Promise<{autoRenew:false;accessUntil:number}>;paymentForSeats?:PaymentForSeats
}){
 const {c,lang,labels}=useLabels(),id=useId();
 const remaining=confirmedSeatLimit===null?null:capacityAgainstRoster(confirmedSeatLimit,used);
 const freeSeats=remaining?new Intl.NumberFormat(lang).format(remaining.available):
  confirmedSeatLimit===null?labels.noPlan:labels.unknown;
 return <section className="dashboard-panel agency-subscription-preview" aria-labelledby={id+'-summary'}>
  <div className="panel-heading"><h2 id={id+'-summary'}>{c.title}</h2></div>
  <div className="monthly-summary-grid">
   {used!==null&&<div><span>{kind==='factory'?labels.factoryUsed:labels.used}</span><strong>{used}</strong></div>}
   <div><span>{labels.free}</span>{remaining?<strong>{freeSeats}</strong>:<small>{freeSeats}</small>}</div>
  </div>
  <SubscriptionLauncher organizationId={organizationId} kind={kind} used={used} billing={billing} paymentForSeats={paymentForSeats}/>
  {billing?.organizationId===organizationId&&billing.autoRenew===true&&cancelRenewal&&<DisableSubscriptionRenewal key={organizationId} lang={lang} cancel={cancelRenewal}/>} 
 </section>;
}
export function SubscriptionPreview({kind,organizationId,namesEnabled=false,factoryMembershipId,billing,cancelRenewal,paymentForSeats}:{kind:'agency'|'factory';organizationId:string;namesEnabled?:boolean;factoryMembershipId?:string;billing?:BillingManagementSnapshot;cancelRenewal?:()=>Promise<{autoRenew:false;accessUntil:number}>;paymentForSeats?:PaymentForSeats}){
 const {labels,lang}=useLabels();
 const members=useMemberNames(kind==='agency'&&namesEnabled?organizationId:undefined);
 const [factoryCount,setFactoryCount]=useState<{organizationId:string;membershipId:string;count:number|null}>();
 useEffect(()=>{
  if(kind!=='factory'||!factoryMembershipId)return;
  const ac=new AbortController();
  void factoryCall('context',undefined,ac.signal).then(parseSetupContext).then(setup=>{
   if(!ac.signal.aborted)setFactoryCount({organizationId,membershipId:factoryMembershipId,count:factoryOwnSeatEstimate(setup,organizationId,factoryMembershipId,Date.now())});
  }).catch(()=>{if(!ac.signal.aborted)setFactoryCount(undefined)});
  return()=>ac.abort();
 },[kind,organizationId,factoryMembershipId]);
 const used=kind==='factory'?(factoryCount?.organizationId===organizationId&&factoryCount.membershipId===factoryMembershipId?factoryCount.count:null):
 kind==='agency'&&namesEnabled&&members.state==='ready'&&members.context?.organizationId===organizationId
  ?new Set(members.context.workers.filter(w=>w.organizationId===organizationId&&w.state==='active').map(w=>w.membershipId)).size:null;
 return <section className="dashboard-panel">
  {used!==null&&<div className="monthly-summary-grid"><div><span>{kind==='factory'?labels.factoryUsed:labels.used}</span><strong>{used}</strong></div></div>}
  <SubscriptionLauncher organizationId={organizationId} kind={kind} used={used} billing={billing} paymentForSeats={paymentForSeats}/>
  {billing?.organizationId===organizationId&&billing.autoRenew===true&&cancelRenewal&&<DisableSubscriptionRenewal key={organizationId} lang={lang} cancel={cancelRenewal}/>}
 </section>;
}

export function SubscriptionLauncher({organizationId,kind,used=null,billing,paymentForSeats}:{organizationId:string;kind:'agency'|'factory';used?:number|null;billing?:BillingManagementSnapshot;paymentForSeats?:PaymentForSeats}){
 const {lang,labels}=useLabels(),id=useId();
 const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null),[opened,setOpened]=useState(false);
 const [promoOrg,setPromoOrg]=useState<string|null>(null);
 // Keep the code in this launcher only, never persisted across sessions.
 const [promo,setPromo]=useState<{organizationId:string;code:string}>();
 const promoCode=promo?.organizationId===organizationId?promo.code:'';

 useEffect(()=>{
  if(!opened)return;
  const abort=new AbortController();
  void subscriptionPromoAvailable(organizationId,abort.signal)
   .then(available=>{if(!abort.signal.aborted){setPromoOrg(available?organizationId:null);if(!available)setPromo(undefined)}})
   .catch(()=>{});
  return()=>abort.abort();
 },[opened,organizationId]);
 const close=()=>dialog.current?.close();
 const open=()=>{const el=dialog.current;if(el&&!el.open){el.showModal();setOpened(true)}};
 return <>
  <button type="button" className="button button--primary button--small" aria-haspopup="dialog" ref={trigger}
   onClick={open}>{labels.activate}</button>
  {billing&&<SubscriptionBillingNotice organizationId={organizationId} lang={lang} snapshot={billing} used={used} onReview={open}/>}
  <dialog ref={dialog} className="timeax-subscription-dialog timeax-plan-dialog" aria-labelledby={id}
   onClose={event=>{if(event.target===event.currentTarget){setOpened(false);trigger.current?.focus()}}}
   onClick={e=>{if(e.target===e.currentTarget)close()}}>
   <div className="timeax-subscription-sheet">
    {opened&&<SubscriptionCatalog paymentForSeats={paymentForSeats} key={organizationId} lang={lang} organizationId={organizationId} kind={kind} used={used} headingId={id} onClose={close} promoCode={promoCode} onPromoCode={code=>setPromo(code?{organizationId,code}:undefined)} validatePromo={promoOrg===organizationId?requestSubscriptionPromo:undefined}/>}
   </div>
  </dialog>
 </>;
}
