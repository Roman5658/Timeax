import {useId,useState} from 'react';
import {extraSeatGross,formatPln,maxExtraSeats,promotionalGross,quoteAdditionalSeats,standardPackages,type ActiveSeatPlan,type StandardPackage} from '../modules/subscriptions/domain/package-pricing';
import {SubscriptionCheckoutPreview} from './SubscriptionCheckoutPreview';
import {checkoutCopy} from './subscription-checkout-copy';

const messages={
 pl:{title:'Pakiety miesięczne',vat:'Ceny brutto. Zawierają 23% VAT.',upTo:'Do {n} miejsc',extras:'Dodatkowe miejsca w pakiecie',each:'za miejsce miesięcznie',month:'mies.',pilot:'Planowany pilotaż: 50% zniżki na pierwsze trzy płatne miesiące dla pierwszych 10 firm. Później obowiązuje cena standardowa.',pilotLabel:'Cena w pilotażu',next:'Możesz dodać do 3 miejsc w każdym pakiecie. Jeśli potrzebujesz więcej, wybierasz wyższy pakiet samodzielnie.',custom:'Od 1 004 miejsc: cena ustalana indywidualnie.'},
 ru:{title:'Месячные тарифы',vat:'В итоговую цену уже входит VAT 23%.',upTo:'До {n} мест',extras:'Дополнительные места в пакете',each:'за место в месяц',month:'мес.',pilot:'План пилота: первым 10 компаниям скидка 50% на первые три платных месяца. Дальше действует обычная цена.',pilotLabel:'Цена в пилоте',next:'В каждом пакете можно добавить до 3 мест. Если нужно больше, следующий пакет выбираешь сам.',custom:'От 1 004 мест: индивидуальная цена.'},
 uk:{title:'Місячні тарифи',vat:'Кінцева ціна вже містить 23% VAT.',upTo:'До {n} місць',extras:'Додаткові місця в пакеті',each:'за місце на місяць',month:'міс.',pilot:'План пілоту: перші 10 компаній отримають 50% знижки на перші три платні місяці. Далі діє звичайна ціна.',pilotLabel:'Ціна в пілоті',next:'У кожному пакеті можна додати до 3 місць. Якщо потрібно більше, обери наступний пакет самостійно.',custom:'Від 1 004 місць: індивідуальна ціна.'},
 en:{title:'Monthly plans',vat:'All prices include 23% VAT.',upTo:'Up to {n} seats',extras:'Extra seats in the plan',each:'per seat per month',month:'mo.',pilot:'Planned pilot: 50% off the first three paid months for the first 10 companies. Standard prices apply after that.',pilotLabel:'Pilot price',next:'Add up to 3 seats per plan. If you need more, choose the next plan yourself.',custom:'From 1,004 seats: individual pricing.'}
};
export function SubscriptionCatalog({lang,kind,organizationId,settingsHref}:{lang:string;kind:'agency'|'factory';organizationId:string;settingsHref:string}){
 const c=messages[lang as keyof typeof messages]??messages.en,id=useId(),[selection,setSelection]=useState<StandardPackage|null>(null);
 const b=checkoutCopy(lang),seats=new Intl.NumberFormat(lang),fmt=(gross:number)=>formatPln(gross,lang);
 return <section aria-labelledby={id}>
  <h3 id={id}>{c.title}</h3>
  <p>{c.vat}</p>
  <p>{c.pilot}</p>
  {selection?<SubscriptionCheckoutPreview key={organizationId+':'+selection.seats} plan={selection} organizationId={organizationId} kind={kind}
    settingsHref={settingsHref} lang={lang} onBack={()=>setSelection(null)}/>:
   <div className="monthly-summary-grid">
    {standardPackages.map(plan=><div key={plan.seats}>
     <span>{c.upTo.replace('{n}',seats.format(plan.seats))}</span>
     <strong>{fmt(plan.gross)} / {c.month}</strong>
     <small>{c.pilotLabel}: {fmt(promotionalGross(plan.gross,50,0))} / {c.month}</small>
     <button type="button" className="button button--outline button--small" aria-label={b.choose+' · '+c.upTo.replace('{n}',seats.format(plan.seats))}
      onClick={()=>setSelection(plan)}>{b.choose}</button>
    </div>)}
   </div>}
  <p><strong>{c.custom}</strong></p>
  <ExtraSeatsPreview lang={lang} active={null}/>
 </section>;
}

// Active payment state must later come from a verified server subscription.
// The hosted catalog deliberately passes null while commercial billing is off.
export function ExtraSeatsPreview({lang,active}:{lang:string;active:ActiveSeatPlan|null}){
 const b=checkoutCopy(lang),id=useId();
 const remaining=(active&&Number.isInteger(active.extraSeats)&&active.extraSeats>=0)?Math.max(0,maxExtraSeats-active.extraSeats):0;
 const [quantity,setQuantity]=useState(1),[show,setShow]=useState(false);
 const quote=quoteAdditionalSeats(active,quantity);
 return <section className="notice-box" aria-labelledby={id}>
  <h4 id={id}>{b.extraTitle}</h4>
  <p><strong>{formatPln(extraSeatGross,lang)}</strong> {b.extraPrice} · VAT 23%</p>
  <p>{b.extraLimit}</p>
  {!active?<p>{b.extrasLock}</p>:remaining===0?<p>{b.extrasFull}</p>:<>
   <label className="field-label">{b.extraSelect}<select value={quantity} onChange={e=>{setQuantity(Number(e.target.value));setShow(false)}}>
    {Array.from({length:remaining},(_,n)=><option key={n+1} value={n+1}>{n+1}</option>)}
   </select></label>
   <button className="button button--outline" type="button" disabled={!quote} onClick={()=>setShow(true)}>{b.extraReview}</button>
   {show&&quote&&<p role="status">{b.futureSubtotal}: {formatPln(quote.monthlyGross,lang)} · {quote.seats} · {b.onlyPreview}</p>}
  </>}
 </section>;
}
