import {useId,useState} from 'react';
import {isPolishNip} from '../modules/subscriptions/domain/billing-profile.mjs';

const translations={
 ru:{title:'Реквизиты продавца',fields:['Компания-продавец','NIP','Юридический адрес','Почта по фактурам','Платёжный оператор','Кто выставляет фактуры'],export:'Скачать реквизиты',load:'Загрузить сохранённые реквизиты',invalid:'Не удалось прочитать файл реквизитов Timeax.',instruction:'Как перейти на реальные платежи',steps:['Подтверди с инкубатором продавца, способ выставления фактур и аккаунт получателя платежей.','Добавь ключи согласованного оператора в защищённые настройки сервера, не в этот файл и не в код. Подключение оператора должно быть готово отдельно.','Проверь оплату, автопродление, отмену и фактуру в песочнице.','В Render открой сервис Timeax → Manual Deploy → Deploy latest commit. Проверь, что релиз Live. Один деплой не включает оплату и не переносит действующие подписки.'],draft:'Сохранение файла не меняет получателя платежей.',pick:'Выбрать оператора',ok:'Реквизиты загружены'},
 pl:{title:'Dane sprzedawcy',fields:['Nazwa sprzedawcy','NIP','Adres siedziby','E-mail do spraw faktur','Operator płatności','Wystawca faktur'],export:'Pobierz dane',load:'Wczytaj zapisane dane',invalid:'Nie udało się odczytać pliku danych Timeax.',instruction:'Jak przejść na płatności rzeczywiste',steps:['Potwierdź z inkubatorem sprzedawcę, sposób wystawiania faktur i konto odbiorcy płatności.','Wprowadź klucze operatora w chronionej konfiguracji serwera, nie w tym pliku i nie w kodzie. Integrację operatora trzeba przygotować osobno.','W środowisku testowym sprawdź płatność, odnowienie, rezygnację i fakturę.','W Render otwórz Timeax → Manual Deploy → Deploy latest commit. Sprawdź status Live. Samo wdrożenie nie uruchamia płatności i nie przenosi abonamentów.'],draft:'Zapis pliku nie zmienia odbiorcy płatności.',pick:'Wybierz operatora',ok:'Wczytano dane'},
 uk:{title:'Реквізити продавця',fields:['Назва продавця','NIP','Юридична адреса','Електронна пошта для рахунків','Платіжний оператор','Хто виставляє рахунки'],export:'Завантажити реквізити',load:'Відкрити збережені реквізити',invalid:'Не вдалося прочитати файл Timeax.',instruction:'Як перейти на реальні платежі',steps:['Підтвердьте з інкубатором продавця, виставлення рахунків та рахунок отримувача платежів.','Додайте ключі в захищені параметри сервера, не в цей файл і не в код. Спочатку підключіть оператора.','У тестовому середовищі перевірте оплату, поновлення, скасування і рахунок.','У Render відкрийте Timeax → Manual Deploy → Deploy latest commit. Перевірте статус Live. Розгортання не вмикає платежі й не переносить підписки.'],draft:'Збереження файлу не змінює отримувача платежів.',pick:'Обрати оператора',ok:'Реквізити відкрито'},
 en:{title:'Seller details',fields:['Seller name','NIP','Registered address','Invoice contact email','Payment provider','Invoice issuer'],export:'Download details',load:'Open saved details',invalid:'Could not read the Timeax details file.',instruction:'How to switch to live payments',steps:['Confirm the seller, invoice process and payment recipient with the incubator.','Put provider keys in protected server settings, not this file or the code. Integrate the provider separately first.','Test payment, renewal, cancellation and invoices in the sandbox.','In Render open Timeax → Manual Deploy → Deploy latest commit. Verify the release is Live. Deploying does not turn on payments or migrate subscriptions.'],draft:'Saving this file does not change the payment recipient.',pick:'Choose a provider',ok:'Details loaded'},
};
export function ownerSellerCopy(lang:string){return translations[lang as keyof typeof translations]??translations.en;}
const fields=['legalName','nip','registeredAddress','invoiceEmail','provider','invoiceIssuer'] as const;
type Seller=Record<typeof fields[number],string>;
const blank:Seller={legalName:'',nip:'',registeredAddress:'',invoiceEmail:'',provider:'',invoiceIssuer:''};
const providers=['PayPal Business','Przelewy24','Other'];
export function parseOwnerSellerFile(input:unknown):Seller{
 if(!input||typeof input!=='object')throw Error('invalid');
 const doc=input as {version?:unknown;seller?:Partial<Seller>};
 if(doc.version!==1||!doc.seller||typeof doc.seller!=='object'||Object.keys(doc.seller).length!==fields.length)throw Error('invalid');
 const seller={...blank};
 for(const k of fields){const value=doc.seller[k];if(typeof value!=='string'||value.length>240||/[\u0000-\u001f\u007f]/.test(value))throw Error('invalid');seller[k]=value.trim()}
 if(seller.nip&&!isPolishNip(seller.nip)||seller.provider&&!providers.includes(seller.provider))throw Error('invalid');
 return seller;
}

export function OwnerSellerSettings({lang}:{lang:string}){
 const c=ownerSellerCopy(lang),id=useId(),[seller,setSeller]=useState({...blank}),[notice,setNotice]=useState('');
 const update=(k:typeof fields[number],v:string)=>{setNotice('');setSeller(s=>({...s,[k]:v}))};
 const exportFile=()=>{
  const data=parseOwnerSellerFile({version:1,seller});
  const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,seller:data},null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='timeax-seller-draft.json';document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
 };
 return <section className="owner-panel__card" aria-label={c.title}>
  <form className="auth-form" onSubmit={e=>{e.preventDefault();try{exportFile()}catch{setNotice(c.invalid)}}}>
   {fields.map((k,i)=><label className="field-label" key={k}>{c.fields[i]}{k==='provider'?
    <select value={seller[k]} onChange={e=>update(k,e.target.value)}><option value="">{c.pick}</option>{providers.map(p=><option key={p}>{p}</option>)}</select>:
    <input type={k==='invoiceEmail'?'email':'text'} inputMode={k==='nip'?'numeric':undefined} autoComplete="off" maxLength={k==='nip'?10:240}
     value={seller[k]} onChange={e=>update(k,k==='nip'?e.target.value.replace(/\D/g,''):e.target.value)}/>}</label>)}
   <p>{c.draft}</p>
   <div className="form-actions"><button type="submit" className="button button--primary">{c.export}</button></div>
  </form>
  <label className="field-label" htmlFor={id}>{c.load}</label>
  <input id={id} type="file" accept=".json,application/json" onChange={async e=>{
   const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(!f)return;
   try{if(f.size>4000)throw Error();setSeller(parseOwnerSellerFile(JSON.parse(await f.text())));setNotice(c.ok)}catch{setNotice(c.invalid)}
  }}/>
  {notice&&<p role="status">{notice}</p>}
  <details><summary>{c.instruction}</summary><ol>{c.steps.map(s=><li key={s}>{s}</li>)}</ol></details>
 </section>;
}
