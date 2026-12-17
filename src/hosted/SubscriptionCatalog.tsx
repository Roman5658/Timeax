import {useId,useState} from 'react';
import {extraSeatGross,formatPln,maxExtraSeats,packageTotal,promotionalGross,standardPackages} from '../modules/subscriptions/domain/package-pricing';

const messages={
 pl:{title:'Pakiety miesięczne',vat:'Ceny brutto. Zawierają 23% VAT.',upTo:'Do {n} miejsc',extras:'Dodatkowe miejsca w pakiecie',each:'za miejsce miesięcznie',month:'mies.',pilot:'Planowany pilotaż: 50% zniżki na pierwsze trzy płatne miesiące dla pierwszych 10 firm. Później obowiązuje cena standardowa.',pilotLabel:'Cena w pilotażu',next:'Możesz dodać do 3 miejsc w każdym pakiecie. Jeśli potrzebujesz więcej, wybierasz wyższy pakiet samodzielnie.',custom:'Od 1 004 miejsc: cena ustalana indywidualnie.'},
 ru:{title:'Месячные тарифы',vat:'В итоговую цену уже входит VAT 23%.',upTo:'До {n} мест',extras:'Дополнительные места в пакете',each:'за место в месяц',month:'мес.',pilot:'План пилота: первым 10 компаниям скидка 50% на первые три платных месяца. Дальше действует обычная цена.',pilotLabel:'Цена в пилоте',next:'В каждом пакете можно добавить до 3 мест. Если нужно больше, следующий пакет выбираешь сам.',custom:'От 1 004 мест: индивидуальная цена.'},
 uk:{title:'Місячні тарифи',vat:'Кінцева ціна вже містить 23% VAT.',upTo:'До {n} місць',extras:'Додаткові місця в пакеті',each:'за місце на місяць',month:'міс.',pilot:'План пілоту: перші 10 компаній отримають 50% знижки на перші три платні місяці. Далі діє звичайна ціна.',pilotLabel:'Ціна в пілоті',next:'У кожному пакеті можна додати до 3 місць. Якщо потрібно більше, обери наступний пакет самостійно.',custom:'Від 1 004 місць: індивідуальна ціна.'},
 en:{title:'Monthly plans',vat:'All prices include 23% VAT.',upTo:'Up to {n} seats',extras:'Extra seats in the plan',each:'per seat per month',month:'mo.',pilot:'Planned pilot: 50% off the first three paid months for the first 10 companies. Standard prices apply after that.',pilotLabel:'Pilot price',next:'Add up to 3 seats per plan. If you need more, choose the next plan yourself.',custom:'From 1,004 seats: individual pricing.'}
};
export function SubscriptionCatalog({lang}:{lang:string}){
 const c=messages[lang as keyof typeof messages]??messages.en,id=useId(),[extras,setExtras]=useState(0);
 const seats=new Intl.NumberFormat(lang),fmt=(gross:number)=>formatPln(gross,lang);
 return <section aria-labelledby={id}>
  <h3 id={id}>{c.title}</h3>
  <p>{c.vat}</p>
  <p>{c.pilot}</p>
  <label className="field-label">{c.extras} · {fmt(extraSeatGross)} {c.each}
   <select value={extras} onChange={event=>setExtras(Number(event.target.value))}>
    {Array.from({length:maxExtraSeats+1},(_,n)=><option key={n} value={n}>{n}</option>)}
   </select>
  </label>
  <div className="monthly-summary-grid" aria-live="polite">
   {standardPackages.map(plan=>{
    const total=packageTotal(plan,extras);
    return <div key={plan.seats}>
     <span>{c.upTo.replace('{n}',seats.format(total.seats))}</span>
     <strong>{fmt(total.gross)} / {c.month}</strong>
     <small>{c.pilotLabel}: {fmt(promotionalGross(total.gross,50,0))} / {c.month}</small>
    </div>;
   })}
  </div>
  <p>{c.next}</p>
  <p><strong>{c.custom}</strong></p>
 </section>;
}
