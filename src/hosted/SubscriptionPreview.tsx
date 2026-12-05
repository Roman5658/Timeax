import {useId,useState} from 'react';
import {useTranslation} from 'react-i18next';

const copy={
 pl:{title:'Abonament',status:'Płatności jeszcze nie są włączone',access:'Dostęp do obecnego obszaru pracy pozostaje bez zmian.',agency:'Limit agencji obejmuje jej pracowników niezależnie od zakładu.',factory:'Limit zakładu obejmuje tylko własnych pracowników. Pracownicy agencji nie zajmują miejsc.',estimate:'Sprawdź orientacyjny limit',workers:'Liczba własnych pracowników do obliczenia',plan:'Przykładowy limit planu',seats:'Wolne miejsca w kalkulacji',over:'Liczba pracowników przekracza ten limit.',note:'To kalkulacja, nie stan konta ani zamówienie. Nie zapisujemy tych danych.',trial:'Planowane: 7 dni próby od pierwszej rejestracji, bez karty.',grace:'Po okresie abonamentu: 3 dni na przedłużenie, a następnie tylko archiwum. Te ograniczenia nie są jeszcze włączone.'},
 ru:{title:'Подписка',status:'Оплата пока не подключена',access:'Доступ к текущему рабочему кабинету не меняется.',agency:'В лимит входят сотрудники агентства на всех его производствах.',factory:'В лимит завода входят только свои сотрудники. Работники от агентств не занимают места.',estimate:'Прикинуть, сколько мест нужно',workers:'Количество своих работников для расчёта',plan:'Пример лимита тарифа',seats:'Свободных мест по расчёту',over:'На этом тарифе не хватит мест.',note:'Это расчёт, а не статус аккаунта или заказ. Введённые данные не сохраняются.',trial:'Запланировано: 7 бесплатных дней при первой регистрации, без карты.',grace:'После подписки: 3 дня на продление, затем только архив. Эти ограничения пока не включены.'},
 uk:{title:'Підписка',status:'Оплату ще не підключено',access:'Доступ до поточного робочого кабінету залишається без змін.',agency:'До ліміту входять працівники агенції на всіх її виробництвах.',factory:'До ліміту заводу входять лише власні працівники. Працівники від агенцій не займають місця.',estimate:'Оцінити потрібну кількість місць',workers:'Кількість власних працівників для розрахунку',plan:'Приклад ліміту тарифу',seats:'Вільні місця за розрахунком',over:'У цьому тарифі бракує місць.',note:'Це розрахунок, а не стан акаунта чи замовлення. Введені дані не зберігаються.',trial:'Заплановано: 7 днів пробного періоду після першої реєстрації, без картки.',grace:'Після підписки: 3 дні на продовження, потім лише архів. Ці обмеження ще не діють.'},
 en:{title:'Subscription',status:'Payments are not enabled yet',access:'Access to your current workspace is unchanged.',agency:'The agency limit covers its workers across all worksites.',factory:'The factory limit covers its own workers only. Agency workers do not use factory seats.',estimate:'Estimate seats',workers:'Number of your own workers for this estimate',plan:'Example plan limit',seats:'Estimated free seats',over:'This plan would not have enough seats.',note:'This is an estimate, not account status or an order. Entries are not saved.',trial:'Planned: seven free days from first registration without a card.',grace:'After expiry: three days to renew, then archive-only access. These restrictions are not enabled yet.'}
};
export function hostedSubscriptionCopy(language?:string){
 const lang=(language??'pl').split('-')[0];
 return copy[lang as keyof typeof copy]??copy.en;
}
export function SubscriptionPreview({kind}:{kind:'agency'|'factory'}){
 const {i18n}=useTranslation(), c=hostedSubscriptionCopy(i18n.resolvedLanguage), id=useId();
 const [limit,setLimit]=useState(30), [workers,setWorkers]=useState('');
 const count=/^\d{1,5}$/.test(workers)?Number(workers):null;
 return <section className="dashboard-panel" aria-labelledby={id+'-status'}>
  <div className="panel-heading"><h2 id={id+'-status'}>{c.status}</h2></div>
  <p>{c.access}</p><p>{c[kind]}</p>
  <ul><li>{c.trial}</li><li>{c.grace}</li></ul>
  <details><summary>{c.estimate}</summary>
   <div className="workflow-form">
    <label className="field-label" htmlFor={id+'-workers'}>{c.workers}<input id={id+'-workers'} inputMode="numeric" value={workers} maxLength={5} onChange={event=>setWorkers(event.target.value.replace(/[^0-9]/g,''))}/></label>
    <label className="field-label" htmlFor={id+'-limit'}>{c.plan}<select id={id+'-limit'} value={limit} onChange={event=>setLimit(Number(event.target.value))}><option value={30}>30</option><option value={100}>100</option></select></label>
   </div>
   {count!==null&&<p role="status">{c.seats}: <strong>{Math.max(0,limit-count)}</strong>{count>limit?' · '+c.over:''}</p>}
   <p className="muted-copy">{c.note}</p>
  </details>
 </section>;
}
