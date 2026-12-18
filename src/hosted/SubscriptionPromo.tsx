import {useEffect,useId,useRef,useState} from 'react';
import {validatedPromoQuote,type PromoPrice,type PromoValidator} from '../modules/subscriptions/domain/promo-quote';
import {formatPln} from '../modules/subscriptions/domain/package-pricing';

const messages={
 pl:{toggle:'Mam kod promocyjny',code:'Kod promocyjny',apply:'Zastosuj',clear:'Usuń kod',invalid:'Kod nie jest ważny dla tego zamówienia.',retry:'Nie udało się sprawdzić kodu. Spróbuj ponownie.',checking:'Sprawdzam kod…',applied:'Kod zastosowany',renewal:'Po rabacie',discount:'Rabat',first:'Przez pierwsze 3 miesiące'},
 ru:{toggle:'У меня есть промокод',code:'Промокод',apply:'Применить',clear:'Убрать код',invalid:'Код не подходит для этого заказа.',retry:'Не удалось проверить код. Попробуй ещё раз.',checking:'Проверяем код…',applied:'Код применён',renewal:'После скидки',discount:'Скидка',first:'Первые 3 месяца'},
 uk:{toggle:'У мене є промокод',code:'Промокод',apply:'Застосувати',clear:'Прибрати код',invalid:'Код не підходить для цього замовлення.',retry:'Не вдалося перевірити код. Спробуй ще раз.',checking:'Перевіряємо код…',applied:'Код застосовано',renewal:'Після знижки',discount:'Знижка',first:'Перші 3 місяці'},
 en:{toggle:'I have a promo code',code:'Promo code',apply:'Apply',clear:'Remove code',invalid:'This code is not valid for this order.',retry:'Could not check the code. Try again.',checking:'Checking the code…',applied:'Code applied',renewal:'After the discount',discount:'Discount',first:'First 3 months'}
};
export function subscriptionPromoCopy(lang:string){return messages[lang as keyof typeof messages]??messages.en}
export function SubscriptionPromo({organizationId,lang,baseSeats,extraSeats,regularGross,validate,onApplied}:{
 organizationId:string;lang:string;baseSeats:number;extraSeats:number;regularGross:number;
 validate:PromoValidator;onApplied:(p:PromoPrice|null)=>void
}){
 const c=subscriptionPromoCopy(lang),id=useId();
 const [code,setCode]=useState(''),[status,setStatus]=useState<'idle'|'checking'|'invalid'|'error'|'applied'>('idle');
 const current=useRef<AbortController|null>(null);
 useEffect(()=>()=>current.current?.abort(),[]);
 function clear(){
  current.current?.abort();current.current=null;setStatus('idle');onApplied(null);
 }
 async function apply(input:string){
  clear();
  const cleaned=input.trim();
  if(!cleaned)return;
  const ac=new AbortController();current.current=ac;setStatus('checking');
  try{
   const quote=validatedPromoQuote(await validate({organizationId,code:cleaned,baseSeats,extraSeats},ac.signal),regularGross);
   if(ac.signal.aborted)return;
   setStatus(quote?'applied':'invalid');onApplied(quote);
  }catch{if(!ac.signal.aborted)setStatus('error')}
  finally{if(current.current===ac)current.current=null}
 }
 return <details>
  <summary>{c.toggle}</summary>
  <form className="auth-form" onSubmit={e=>{e.preventDefault();void apply(code)}}>
   <label className="field-label" htmlFor={id}>{c.code}</label>
   <input id={id} type="text" maxLength={96} required autoComplete="off" autoCapitalize="off" spellCheck={false} value={code}
    onChange={e=>{clear();setCode(e.currentTarget.value)}}/>
   <div className="form-actions">
    <button className="button button--outline" type="submit" disabled={!code.trim()||status==='checking'}>{c.apply}</button>
    {!!code&&<button className="button button--outline" type="button" onClick={()=>{clear();setCode('')}}>{c.clear}</button>}
   </div>
   {status==='checking'&&<small role="status">{c.checking}</small>}
   {status==='invalid'&&<small role="alert">{c.invalid}</small>}
   {status==='error'&&<small role="alert">{c.retry}</small>}
  </form>
 </details>;
}
export function SubscriptionPromoTotals({quote,lang}:{quote:PromoPrice;lang:string}){
 const c=subscriptionPromoCopy(lang);
 return <div role="status"><div>{c.first}: <strong>{formatPln(quote.monthlyGross,lang)}</strong></div><div>{c.renewal}: {formatPln(quote.regularGross,lang)}</div></div>;
}
