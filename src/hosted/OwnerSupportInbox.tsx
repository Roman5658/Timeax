import {useState} from "react";

type SupportRequest={id:string;at:string;text:string;reason:string;role:string|null;kind:string|null;
 language:string|null;section:string|null;accountId:string|null;organizationId:string|null;
 state:"open"|"resolved";revision:number;resolvedAt:string|null};
export type SupportRequestList={storage:"process"|"file"|"file-unavailable";maxRows:number;discarded:number;
 open:number;resolved:number;requests:SupportRequest[]};
export type SupportRequestChange={id:string;revision:number;state:"open"|"resolved"};

export const supportInboxCopy={
 ru:{title:"Обращения в техподдержку",empty:"Обращений пока нет. Когда помощник не сможет выполнить запрос, он предложит отправить его сюда.",
  open:"Открытые",resolved:"Решённые",resolve:"Отметить решённым",reopen:"Открыть снова",
  missing:"Совпадений нет.",filter:"Поиск по тексту, роли или кабинету",
  account:"Аккаунт",diagnostics:"Открыть диагностику аккаунта",closedAt:"Решено",
  disk:"Обращения хранятся на настроенном диске.",memory:"Обращения только в памяти сервера: при перезапуске пропадут. Настройте TIMEAX_INCIDENT_JOURNAL_DIR, чтобы хранить на диске.",
  failure:"Запись на диск недоступна: обращения могут пропасть после перезапуска.",removed:"Удалено из-за лимита",
  reasons:{unsupported:"Помощник не умеет",unknown:"Помощник не понял",loading:"Проблема загрузки",report:"Отчёт разработчику",contact:"Связь с разработчиком"},
  roles:{worker:"Работник",agency_admin:"Агентство",team_leader:"Руководитель",factory_admin:"Завод",accountant:"Бухгалтер"},
  kinds:{agency:"кабинет агентства",factory:"кабинет завода"}},
 pl:{title:"Zgłoszenia do wsparcia",empty:"Brak zgłoszeń. Gdy asystent nie będzie mógł wykonać prośby, zaproponuje wysłanie jej tutaj.",
  open:"Otwarte",resolved:"Rozwiązane",resolve:"Oznacz jako rozwiązane",reopen:"Otwórz ponownie",
  missing:"Brak pasujących zgłoszeń.",filter:"Szukaj po tekście, roli lub gabinecie",
  account:"Konto",diagnostics:"Otwórz diagnostykę konta",closedAt:"Rozwiązano",
  disk:"Zgłoszenia zapisane na skonfigurowanym dysku.",memory:"Zgłoszenia tylko w pamięci serwera: znikną po restarcie. Ustaw TIMEAX_INCIDENT_JOURNAL_DIR, aby zapisywać na dysku.",
  failure:"Zapis na dysku niedostępny: zgłoszenia mogą zniknąć po restarcie.",removed:"Usunięto z powodu limitu",
  reasons:{unsupported:"Asystent nie potrafi",unknown:"Asystent nie zrozumiał",loading:"Problem z ładowaniem",report:"Zgłoszenie do programisty",contact:"Kontakt z programistą"},
  roles:{worker:"Pracownik",agency_admin:"Agencja",team_leader:"Kierownik",factory_admin:"Zakład",accountant:"Księgowy"},
  kinds:{agency:"gabinet agencji",factory:"gabinet zakładu"}},
 uk:{title:"Звернення в техпідтримку",empty:"Звернень поки немає. Коли помічник не зможе виконати запит, він запропонує надіслати його сюди.",
  open:"Відкриті",resolved:"Вирішені",resolve:"Позначити вирішеним",reopen:"Відкрити знову",
  missing:"Збігів немає.",filter:"Пошук за текстом, роллю або кабінетом",
  account:"Акаунт",diagnostics:"Відкрити діагностику акаунта",closedAt:"Вирішено",
  disk:"Звернення зберігаються на налаштованому диску.",memory:"Звернення лише в пам’яті сервера: після перезапуску зникнуть. Налаштуйте TIMEAX_INCIDENT_JOURNAL_DIR для зберігання на диску.",
  failure:"Запис на диск недоступний: звернення можуть зникнути після перезапуску.",removed:"Видалено через ліміт",
  reasons:{unsupported:"Помічник не вміє",unknown:"Помічник не зрозумів",loading:"Проблема завантаження",report:"Звіт розробнику",contact:"Зв’язок із розробником"},
  roles:{worker:"Працівник",agency_admin:"Агенція",team_leader:"Керівник",factory_admin:"Завод",accountant:"Бухгалтер"},
  kinds:{agency:"кабінет агенції",factory:"кабінет заводу"}},
 en:{title:"Support requests",empty:"No requests yet. When the assistant cannot do something, it will offer to send the request here.",
  open:"Open",resolved:"Resolved",resolve:"Mark resolved",reopen:"Reopen",
  missing:"No matching requests.",filter:"Search by text, role or workspace",
  account:"Account",diagnostics:"Open account diagnostics",closedAt:"Resolved",
  disk:"Requests are stored on the configured disk.",memory:"Requests live in server memory only and vanish on restart. Set TIMEAX_INCIDENT_JOURNAL_DIR to store them on disk.",
  failure:"Disk storage is unavailable: requests may be lost on restart.",removed:"Removed at capacity",
  reasons:{unsupported:"Assistant cannot do it",unknown:"Assistant did not understand",loading:"Loading problem",report:"Developer report",contact:"Contact the developer"},
  roles:{worker:"Worker",agency_admin:"Agency",team_leader:"Foreman",factory_admin:"Factory",accountant:"Accountant"},
  kinds:{agency:"agency workspace",factory:"factory workspace"}},
};

export function OwnerSupportInbox({data,lang,onAccount,onChange,disabled}:
 {data:SupportRequestList;lang:keyof typeof supportInboxCopy;onAccount:(id:string)=>void;
  onChange:(value:SupportRequestChange)=>void;disabled:boolean}){
 const copy=supportInboxCopy[lang]??supportInboxCopy.en;
 const [query,setQuery]=useState("");
 const [tab,setTab]=useState<"open"|"resolved">("open");
 const filter=query.trim().toLowerCase();
 const shown=data.requests.filter(row=>row.state===tab&&(!filter||
  [row.text,row.role,row.kind,row.section,row.reason,row.accountId]
   .some(value=>String(value??"").toLowerCase().includes(filter))));
 const date=new Intl.DateTimeFormat(lang,{dateStyle:"short",timeStyle:"medium",timeZone:"Europe/Warsaw"});
 return <section className="owner-panel__card" aria-label={copy.title}>
  <p>{data.storage==="file"?copy.disk:data.storage==="file-unavailable"?copy.failure:copy.memory}
   {data.discarded>0&&<> · {copy.removed}: {data.discarded}</>}</p>
  <div className="owner-panel__filters">
   <button type="button" className="button button--outline" aria-pressed={tab==="open"} onClick={()=>setTab("open")}>{copy.open} ({data.open})</button>
   <button type="button" className="button button--outline" aria-pressed={tab==="resolved"} onClick={()=>setTab("resolved")}>{copy.resolved} ({data.resolved})</button>
   <label className="field-label">{copy.filter}
    <input type="search" maxLength={70} value={query} onChange={event=>setQuery(event.target.value)}/>
   </label>
  </div>
  {!shown.length?<p role="status">{!data.requests.length?copy.empty:copy.missing}</p>
  :<ul className="owner-panel__accounts">{shown.map(row=><li key={row.id}><div>
   <strong>{row.text}</strong>
   <p>{copy.reasons[row.reason as keyof typeof copy.reasons]??row.reason}
    {row.role&&<> · {copy.roles[row.role as keyof typeof copy.roles]??row.role}</>}
    {row.kind&&<> · {copy.kinds[row.kind as keyof typeof copy.kinds]??row.kind}</>}
    {row.section&&<> · {row.section}</>}{row.language&&<> · {row.language}</>}</p>
   <p><time dateTime={row.at}>{date.format(new Date(row.at))}</time>
    {row.resolvedAt&&<> · {copy.closedAt}: <time dateTime={row.resolvedAt}>{date.format(new Date(row.resolvedAt))}</time></>}</p>
   {row.accountId&&<p>{copy.account}: <code>{row.accountId}</code></p>}
  </div><div>
   <button type="button" disabled={disabled} className="button button--outline"
    onClick={()=>onChange({id:row.id,revision:row.revision,state:row.state==="open"?"resolved":"open"})}>
    {row.state==="open"?copy.resolve:copy.reopen}</button>
   {row.accountId&&<button type="button" className="button button--outline" onClick={()=>onAccount(row.accountId!)}>{copy.diagnostics}</button>}
  </div></li>)}</ul>}
 </section>;
}
