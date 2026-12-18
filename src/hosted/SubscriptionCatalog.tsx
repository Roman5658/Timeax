import {EnterpriseQuote} from './EnterpriseQuote';
import {useId,useState} from 'react';
import {capacityForExtras,extraSeatGross,formatPln,netFromGross,packageTotal,promotionalGross,quoteAdditionalSeats,standardPackages,type ActiveSeatPlan,type StandardPackage} from '../modules/subscriptions/domain/package-pricing';
import {SubscriptionCheckoutPreview} from './SubscriptionCheckoutPreview';
import {checkoutCopy} from './subscription-checkout-copy';
import {billingSettingsCopy} from './billing-settings-copy';
import {quoteCopy} from './quote-copy';

const messages={
 pl:{title:'Pakiety miesięczne',vat:'Ceny brutto. Zawierają 23% VAT.',upTo:'Do {n} miejsc',extras:'Dodatkowe miejsca w pakiecie',each:'za miejsce miesięcznie',month:'mies.',pilot:'Planowany pilotaż: 50% zniżki na pierwsze trzy płatne miesiące dla pierwszych 10 płacących firm, z wyłączeniem kont testowych. Później obowiązuje cena standardowa.',pilotLabel:'Cena w pilotażu',custom:'Od 1 001 miejsc: cena ustalana indywidualnie.'},
 ru:{title:'Месячные тарифы',vat:'В итоговую цену уже входит VAT 23%.',upTo:'До {n} мест',extras:'Дополнительные места в пакете',each:'за место в месяц',month:'мес.',pilot:'План пилота: первым 10 компаниям-плательщикам, кроме тестовых скидка 50% на первые три платных месяца. Дальше действует обычная цена.',pilotLabel:'Цена в пилоте',custom:'От 1 001 места: индивидуальная цена.'},
 uk:{title:'Місячні тарифи',vat:'Кінцева ціна вже містить 23% VAT.',upTo:'До {n} місць',extras:'Додаткові місця в пакеті',each:'за місце на місяць',month:'міс.',pilot:'План пілоту: перші 10 компаній-платників (крім тестових) отримають 50% знижки на перші три платні місяці. Далі діє звичайна ціна.',pilotLabel:'Ціна в пілоті',custom:'Від 1 001 місця: індивідуальна ціна.'},
 en:{title:'Monthly plans',vat:'All prices include 23% VAT.',upTo:'Up to {n} seats',extras:'Extra seats in the plan',each:'per seat per month',month:'mo.',pilot:'Planned pilot: 50% off the first three paid months for the first 10 paying companies, excluding test accounts. Standard prices apply after that.',pilotLabel:'Pilot price',custom:'From 1,001 seats: individual pricing.'}
};
const quickStart={
 "pl": [
  "Jak zacząć",
  "Dodaj miejsce pracy, zaproś pierwszego pracownika i sprawdź, czy jego pierwsza zmiana pojawia się w ewidencji."
 ],
 "ru": [
  "С чего начать",
  "Добавь площадку, пригласи первого работника и проверь, что его первая смена появилась в учёте."
 ],
 "uk": [
  "З чого почати",
  "Додай майданчик, запроси першого працівника й перевір, чи його перша зміна з’явилася в обліку."
 ],
 "en": [
  "Getting started",
  "Add a worksite, invite your first worker and check that their first shift appears in time tracking."
 ]
} as const;
export function SubscriptionCatalog({lang,organizationId,settingsHref}:{lang:string;organizationId:string;settingsHref:string}){
 const c=messages[lang as keyof typeof messages]??messages.en,id=useId(),[selection,setSelection]=useState<StandardPackage|null>(null);
 const [chosen,seatsChosen]=useState<number|null>(null);
 const b=checkoutCopy(lang),copy=billingSettingsCopy(lang),seats=new Intl.NumberFormat(lang),fmt=(gross:number)=>formatPln(gross,lang);
 return <section aria-labelledby={id}>
  <h3 id={id}>{c.title}</h3>
  <p>{c.vat}</p>
  <p>{c.pilot}</p>
  <details><summary>{(quickStart[lang as keyof typeof quickStart]??quickStart.en)[0]}</summary><p>{(quickStart[lang as keyof typeof quickStart]??quickStart.en)[1]}</p></details>
  <p>{b.extraLimit}</p>
  {selection?<><SubscriptionCheckoutPreview key={organizationId+':'+selection.seats} plan={selection} organizationId={organizationId}
    settingsHref={settingsHref} lang={lang} onBack={()=>{setSelection(null);seatsChosen(null)}}/>
   {capacityForExtras(selection.seats)>0&&<button type="button" className="button button--outline" aria-expanded={chosen===selection.seats}
    onClick={()=>seatsChosen(chosen===selection.seats?null:selection.seats)}>{b.extraTitle}</button>}
   {chosen===selection.seats&&<ExtrasEstimate key={selection.seats} lang={lang} plan={selection} onClose={()=>seatsChosen(null)}/>}
  </>:
   <div className="monthly-summary-grid">
    {standardPackages.map(plan=><div key={plan.seats}>
     <span>{c.upTo.replace('{n}',seats.format(plan.seats))}</span>
     <strong>{fmt(plan.gross)} · {quoteCopy(lang).gross} / {c.month}</strong>
     <small>{fmt(netFromGross(plan.gross))} · {quoteCopy(lang).net} / {c.month}</small>
     <small>{c.pilotLabel}: {fmt(promotionalGross(plan.gross,50,0))} · {quoteCopy(lang).gross} / {c.month}</small>
     <button type="button" className="button button--outline button--small" aria-label={b.choose+' · '+c.upTo.replace('{n}',seats.format(plan.seats))}
      onClick={()=>{setSelection(plan);seatsChosen(null)}}>{b.choose}</button>
     {capacityForExtras(plan.seats)>0&&<button type="button" className="button button--outline button--small" aria-expanded={chosen===plan.seats}
      onClick={()=>seatsChosen(chosen===plan.seats?null:plan.seats)}>{b.extraTitle}</button>}
     {chosen===plan.seats&&<ExtrasEstimate key={plan.seats} lang={lang} plan={plan} onClose={()=>seatsChosen(null)}/>}
    </div>)}
   </div>}
  <EnterpriseQuote organizationId={organizationId} settingsHref={settingsHref} lang={lang}/>
  <p>{copy.extrasExplain}</p>
 </section>;
}

function ExtrasEstimate({plan,lang,onClose}:{plan:StandardPackage;lang:string;onClose:()=>void}){
 const c=billingSettingsCopy(lang),b=checkoutCopy(lang),[count,setCount]=useState(1);
 const total=packageTotal(plan,count),q=quoteCopy(lang);
 return <section className="notice-box">
  <button type="button" className="button button--outline button--small" aria-label={q.clearExtras} onClick={onClose}>× {q.clearExtras}</button>
  <p>{formatPln(extraSeatGross,lang)} · {quoteCopy(lang).gross} ({formatPln(netFromGross(extraSeatGross),lang)} · {quoteCopy(lang).net}) {b.extraPrice}</p>
  <label className="field-label">{b.extraSelect}<select value={count} onChange={e=>setCount(Number(e.target.value))}>
   <option value={0}>{q.noExtras}</option>
   {Array.from({length:capacityForExtras(plan.seats)},(_,i)=>i+1).map(n=><option key={n} value={n}>{n}</option>)}
  </select></label>
  <p aria-live="polite">{c.total}: <strong>{formatPln(total.gross,lang)} · {q.gross}</strong> ({formatPln(netFromGross(total.gross),lang)} · {q.net}) · {total.seats}</p>
  <p>{c.extrasExplain}</p>
 </section>;
}
// Active payment state must later come from a verified server subscription.
// The hosted catalog deliberately passes null while commercial billing is off.
export function ExtraSeatsPreview({lang,active}:{lang:string;active:ActiveSeatPlan|null}){
 const b=checkoutCopy(lang),id=useId();
 const remaining=(active&&Number.isInteger(active.extraSeats)&&active.extraSeats>=0)?Math.max(0,capacityForExtras(active.baseSeats)-active.extraSeats):0;
 const [quantity,setQuantity]=useState(1),[show,setShow]=useState(false);
 const quote=quoteAdditionalSeats(active,quantity);
 return <section className="notice-box" aria-labelledby={id}>
  <h4 id={id}>{b.extraTitle}</h4>
  <p><strong>{formatPln(extraSeatGross,lang)}</strong> · {quoteCopy(lang).gross} ({formatPln(netFromGross(extraSeatGross),lang)} · {quoteCopy(lang).net}) {b.extraPrice}</p>
  <p>{b.extraLimit}</p>
  {!active?<p>{b.extrasLock}</p>:remaining===0?<p>{b.extrasFull}</p>:<>
   <label className="field-label">{b.extraSelect}<select value={quantity} onChange={e=>{setQuantity(Number(e.target.value));setShow(false)}}>
    <option value={0}>{quoteCopy(lang).noExtras}</option>
    {Array.from({length:remaining},(_,n)=><option key={n+1} value={n+1}>{n+1}</option>)}
   </select></label>
   <button className="button button--outline" type="button" disabled={!quote} onClick={()=>setShow(true)}>{b.extraReview}</button>
   {show&&quote&&<p role="status">{b.futureSubtotal}: {formatPln(quote.monthlyGross,lang)} · {quoteCopy(lang).gross} ({formatPln(netFromGross(quote.monthlyGross),lang)} · {quoteCopy(lang).net}) · {quote.seats} · {b.onlyPreview}</p>}
  </>}
 </section>;
}
