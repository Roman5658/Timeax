import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {validatedPromoQuote,type PromoPrice,type PromoValidator} from '../modules/subscriptions/domain/promo-quote';
import {previewBillingDates} from '../modules/subscriptions/domain/billing-preview-dates';
import {formatPln} from '../modules/subscriptions/domain/package-pricing';

const messages={
 pl:{toggle:'Mam kod promocyjny',code:'Kod promocyjny',apply:'Zastosuj',clear:'Usuń kod',invalid:'Kod nie jest ważny dla tego zamówienia.',retry:'Nie udało się sprawdzić kodu. Spróbuj ponownie.',checking:'Przeliczamy cenę…',applied:'Kod zastosowany',renewal:'Po rabacie',discount:'Rabat na pakiet',first:'Przez pierwsze 3 miesiące',today:'Jeśli płatny abonament zacznie się dziś',next:'Następna płatność',end:'Rabat do',regular:'Standardowa cena od'},
 ru:{toggle:'У меня есть промокод',code:'Промокод',apply:'Применить',clear:'Убрать код',invalid:'Код не подходит для этого заказа.',retry:'Не удалось проверить код. Попробуй ещё раз.',checking:'Пересчитываем цену…',applied:'Код применён',renewal:'После скидки',discount:'Скидка на тариф',first:'Первые 3 месяца',today:'Если платная подписка начнётся сегодня',next:'Следующий платёж',end:'Скидка до',regular:'Полный тариф с'},
 uk:{toggle:'У мене є промокод',code:'Промокод',apply:'Застосувати',clear:'Прибрати код',invalid:'Код не підходить для цього замовлення.',retry:'Не вдалося перевірити код. Спробуй ще раз.',checking:'Перераховуємо ціну…',applied:'Код застосовано',renewal:'Після знижки',discount:'Знижка на тариф',first:'Перші 3 місяці',today:'Якщо платна підписка почнеться сьогодні',next:'Наступний платіж',end:'Знижка до',regular:'Повний тариф з'},
 en:{toggle:'I have a promo code',code:'Promo code',apply:'Apply',clear:'Remove code',invalid:'This code is not valid for this order.',retry:'Could not check the code. Try again.',checking:'Recalculating price…',applied:'Code applied',renewal:'After the discount',discount:'Plan discount',first:'First 3 months',today:'If your paid subscription starts today',next:'Next payment',end:'Discount through',regular:'Regular price from'}
};
export function subscriptionPromoCopy(lang:string){return messages[lang as keyof typeof messages]??messages.en}
type PromoStatus='idle'|'checking'|'invalid'|'error'|'applied';
type Resolved={key:string;status:'invalid'|'error'|'applied';quote:PromoPrice|null};

export function useSubscriptionPromo({organizationId,baseSeats,extraSeats,regularGross,code,validate}:{
 organizationId:string;baseSeats:number;extraSeats:number;regularGross:number;code:string;validate?:PromoValidator
}){
 const [attempt,retry]=useState(0),[result,setResult]=useState<Resolved>();
 const key=JSON.stringify([organizationId,baseSeats,extraSeats,regularGross,code,attempt]);
 const active=!!(validate&&baseSeats&&code);
 useEffect(()=>{
  if(!active||!validate)return;
  const controller=new AbortController();
  const timer=window.setTimeout(()=>{if(!controller.signal.aborted){
   setResult({key,status:'error',quote:null});controller.abort();
  }},8000);
  void validate({organizationId,code,baseSeats,extraSeats},controller.signal).then(result=>{
   if(controller.signal.aborted)return;
   const quote=validatedPromoQuote(result,regularGross);
   setResult({key,status:quote?'applied':'invalid',quote});
  }).catch(()=>{if(!controller.signal.aborted)setResult({key,status:'error',quote:null})})
   .finally(()=>window.clearTimeout(timer));
  return()=>{window.clearTimeout(timer);controller.abort()};
 },[key,active,validate,organizationId,code,baseSeats,extraSeats,regularGross]);
 const current=active&&result?.key===key?result:undefined;
 const status:PromoStatus=active?current?.status??'checking':'idle';
 return {status,promo:current?.quote??null,retry:()=>retry(n=>n+1)};
}

export function OrderDisclosure({id,open,children}:{id:string;open:boolean;children:ReactNode}){
 return <div id={id} className="timeax-order-collapse" data-expanded={open} aria-hidden={!open} inert={!open}><div>{children}</div></div>;
}

export function SubscriptionPromo({lang,code,status,onApply,onClear}:{
 lang:string;code:string;status:PromoStatus;onApply:(code:string)=>void;onClear:()=>void
}){
 const c=subscriptionPromoCopy(lang),id=useId(),toggle=useRef<HTMLButtonElement>(null),submitted=useRef(false);
 const [draft,setDraft]=useState(code),[open,setOpen]=useState(false);
 useEffect(()=>{
  if(status==='applied'&&submitted.current){submitted.current=false;setOpen(false);toggle.current?.focus({preventScroll:true})}
  else if(status==='invalid'||status==='error')submitted.current=false;
 },[status]);
 return <div className="timeax-order-promo">
  <button ref={toggle} type="button" className="button button--outline button--small" aria-expanded={open} aria-controls={id+'-panel'} onClick={()=>setOpen(v=>!v)}>{c.toggle}</button>
  {status==='applied'&&<small role="status">{c.applied}</small>}
  <OrderDisclosure id={id+'-panel'} open={open}>
   <form className="auth-form timeax-promo-form" onSubmit={e=>{e.preventDefault();if(!draft.trim())return;submitted.current=true;onApply(draft.trim())}}>
    <label className="field-label">{c.code}<input id={id} type="text" maxLength={100} required autoComplete="off" autoCapitalize="off" spellCheck={false} value={draft}
     onChange={e=>setDraft(e.currentTarget.value)}/></label>
    <div className="form-actions">
     <button className="button button--outline" type="submit" disabled={!draft.trim()||status==='checking'}>{c.apply}</button>
     {(!!draft||!!code)&&<button className="button button--outline" type="button" onClick={()=>{submitted.current=false;setDraft('');onClear()}}>{c.clear}</button>}
    </div>
   </form>
  </OrderDisclosure>
  {status==='checking'&&<small role="status">{c.checking}</small>}
  {status==='invalid'&&<small role="alert">{c.invalid}</small>}
  {status==='error'&&<small role="alert">{c.retry}</small>}
 </div>;
}
export function SubscriptionPromoTotals({quote,lang,firstPaid,prices=false}:{quote:PromoPrice;lang:string;firstPaid:string;prices?:boolean}){
 const c=subscriptionPromoCopy(lang),dates=previewBillingDates(firstPaid,quote.paidMonths);
 if(!dates)return null;
 const fmt=new Intl.DateTimeFormat(lang,{dateStyle:'medium',timeZone:'UTC'});
 const date=(day:string)=><time dateTime={day}>{fmt.format(new Date(day+'T00:00:00Z'))}</time>;
 return <div className="timeax-order-promo-dates">
  {prices&&<p>{c.first}: <strong>{formatPln(quote.monthlyGross,lang)}</strong></p>}
  <small>{c.today}</small>
  <dl>
   <div><dt>{c.next}</dt><dd>{date(dates.nextCharge)}</dd></div>
   <div><dt>{c.end}</dt><dd>{date(dates.discountThrough)}</dd></div>
   <div><dt>{c.regular}</dt><dd>{date(dates.regularFrom)}{prices&&<> · {formatPln(quote.regularGross,lang)}</>}</dd></div>
  </dl>
 </div>;
}
