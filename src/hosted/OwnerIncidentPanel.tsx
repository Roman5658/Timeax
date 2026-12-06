import { useState } from "react";

type Incident = {
  id: string;
  operation: string;
  method: string;
  status: number;
  reason: "exception" | "unavailable" | "timeout" | "server-error";
  accountId: string | null;
  firstAt: string;
  lastAt: string;
  count: number;
  revision: number;
  state: IncidentState;
  resolvedAt: string|null;
  reopenedAt: string|null;
  resolution: "owner"|"confirmed-read"|null;
};
export type IncidentList = { storage: "process"|"file"|"file-unavailable"; openRetentionDays:number; resolvedRetentionDays:number; maxRows: number; discarded:number; open:number; resolved:number; incidents: Incident[] };

export const incidentCopy = {
  pl: { title: "Dziennik błędów", empty: "Nie odnotowano błędów serwera.", scope: "Dziennik obejmuje błędy serwera. Wpisy są usuwane po restarcie i najpóźniej po 24 godzinach od ostatniego wystąpienia. Limit: 200 wpisów.", actor: "Konto", unknown: "Nie ustalono konta", latest: "Ostatnio", first: "Pierwsze wystąpienie", count: "Liczba", id: "Identyfikator błędu", details: "Otwórz diagnostykę konta", filter: "Szukaj po operacji, koncie lub kodzie", missing: "Brak pasujących błędów." },
  ru: { title: "Журнал ошибок", empty: "Серверных ошибок пока нет.", scope: "Здесь сбои сервера. Записи очищаются при перезапуске или через 24 часа после последнего повторения. Максимум 200 записей.", actor: "Аккаунт", unknown: "Аккаунт не установлен", latest: "Последний сбой", first: "Первый сбой", count: "Повторений", id: "Номер ошибки", details: "Открыть диагностику аккаунта", filter: "Поиск по действию, аккаунту или коду", missing: "Совпадений нет." },
  uk: { title: "Журнал помилок", empty: "Серверних помилок поки немає.", scope: "Тут збої сервера. Записи видаляються під час перезапуску або через 24 години після останнього повторення. Максимум 200 записів.", actor: "Акаунт", unknown: "Акаунт не встановлено", latest: "Останній збій", first: "Перший збій", count: "Повторень", id: "Номер помилки", details: "Відкрити діагностику акаунта", filter: "Пошук за дією, акаунтом або кодом", missing: "Збігів немає." },
  en: { title: "Error log", empty: "No server errors have been recorded.", scope: "Server errors only. Entries clear on restart or after 24 hours since their last occurrence. Up to 200 entries.", actor: "Account", unknown: "No verified account identified", latest: "Last occurrence", first: "First occurrence", count: "Count", id: "Incident ID", details: "Open account diagnostics", filter: "Search by operation, account, or code", missing: "No matching errors." },
};
const reasonCopy = {
  pl: {"exception":"Wyjątek serwera", "unavailable":"Usługa niedostępna","timeout":"Przekroczono czas oczekiwania","server-error":"Błąd serwera"},
  ru: {"exception":"Исключение на сервере", "unavailable":"Сервис недоступен","timeout":"Истекло время ожидания","server-error":"Сбой сервера"},
  uk: {"exception":"Виняток на сервері", "unavailable":"Сервіс недоступний","timeout":"Час очікування вичерпано","server-error":"Збій сервера"},
  en: {"exception":"Server exception", "unavailable":"Service unavailable","timeout":"Timed out","server-error":"Server failure"},
};

const lifecycleCopy = {
 pl:{open:"Otwarte",resolved:"Rozwiązane",first:"Najnowsze",old:"Najstarsze",most:"Najwięcej powtórzeń",sort:"Kolejność",resolve:"Oznacz jako rozwiązany",reopen:"Otwórz ponownie",closedAt:"Rozwiązano",reopened:"Ponownie otwarto",previous:"Poprzednie rozwiązanie",owner:"Ręcznie",auto:"Potwierdzony odczyt",time:"30 dni dla otwartych od ostatniego zdarzenia i 30 dni od rozwiązania dla zamkniętych. Limit: 500. Automatyczne rozwiązywanie dotyczy tylko wybranych operacji odczytu.",disk:"Zapis na skonfigurowanym dysku.",memory:"Tylko w pamięci. Restart wyczyści dziennik.",failure:"Nie można zapisać na dysku. Najnowsze wpisy mogą zniknąć po restarcie.",removed:"Usunięto z powodu limitu"},
 ru:{open:"Открытые",resolved:"Решённые",first:"Сначала новые",old:"Сначала старые",most:"Больше повторов",sort:"Порядок",resolve:"Отметить решённой",reopen:"Открыть снова",closedAt:"Решена",reopened:"Открыта снова",previous:"Предыдущее решение",owner:"Вручную",auto:"Подтверждена успешная загрузка",time:"Открытые хранятся 30 дней от последней активности, решённые — 30 дней после решения. Лимит: 500. Автоматически закрываются только некоторые сбои чтения.",disk:"Запись на настроенный диск.",memory:"Только в памяти. При перезапуске журнал очистится.",failure:"Запись на диск недоступна. Последние записи могут пропасть после перезапуска.",removed:"Удалено из-за лимита"},
 uk:{open:"Відкриті",resolved:"Вирішені",first:"Спочатку нові",old:"Спочатку старі",most:"Більше повторень",sort:"Порядок",resolve:"Позначити вирішеною",reopen:"Відкрити знову",closedAt:"Вирішено",reopened:"Відкрито знову",previous:"Попереднє вирішення",owner:"Вручну",auto:"Підтверджене читання",time:"Відкриті зберігаються 30 днів від останньої активності, вирішені — 30 днів після вирішення. Ліміт: 500. Автоматично закриваються лише деякі помилки читання.",disk:"Запис на налаштований диск.",memory:"Лише в пам’яті. Після перезапуску журнал очиститься.",failure:"Запис на диск недоступний. Останні записи можуть зникнути після перезапуску.",removed:"Видалено через обмеження"},
 en:{open:"Open",resolved:"Resolved",first:"Newest first",old:"Oldest first",most:"Most occurrences",sort:"Order",resolve:"Mark resolved",reopen:"Reopen",closedAt:"Resolved",reopened:"Reopened",previous:"Previous resolution",owner:"Manual",auto:"Confirmed read",time:"Open incidents: 30 days since activity. Resolved incidents: 30 days since resolution. Up to 500. Only selected read failures can resolve automatically.",disk:"Stored on the configured disk.",memory:"Memory only. The log clears on restart.",failure:"Disk storage is unavailable. Recent entries may be lost on restart.",removed:"Removed at capacity"},
};
export type IncidentState="open"|"resolved";
export type IncidentChange={id:string;revision:number;state:IncidentState};

export function OwnerIncidentPanel({ data, lang, onAccount, onChange, disabled }: { data: IncidentList; lang: keyof typeof incidentCopy; onAccount: (id: string) => void; onChange: (value:IncidentChange)=>void; disabled:boolean }) {
  const copy = incidentCopy[lang] ?? incidentCopy.en;
  const labels = reasonCopy[lang] ?? reasonCopy.en;
  const lifecycle=lifecycleCopy[lang]??lifecycleCopy.en;
  const [query, setQuery] = useState("");
  const [tab,setTab]=useState<IncidentState>("open");
  const [order,setOrder]=useState("latest");
  const filter = query.trim().toLowerCase();
  const activity=(r:Incident)=>r.state==="resolved"?(r.resolvedAt??r.lastAt):r.reopenedAt&&r.reopenedAt>r.lastAt?r.reopenedAt:r.lastAt;
  const sortRows=(a:Incident,b:Incident)=>order==="count"?(b.count-a.count||activity(b).localeCompare(activity(a))):order==="oldest"?activity(a).localeCompare(activity(b)):activity(b).localeCompare(activity(a));
  const shown = data.incidents.filter(row => row.state===tab && (!filter || [row.operation, row.method, row.status, row.accountId, row.id].some(value => String(value ?? "").toLowerCase().includes(filter)))).sort(sortRows);
  const date = new Intl.DateTimeFormat(lang, { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Warsaw" });
  const dateTag=(at:string)=><time dateTime={at}>{date.format(new Date(at))}</time>;
  return <section className="owner-panel__card" aria-label={copy.title}>
    <p>{lifecycle.time}</p>
    <p>{data.storage==="file"?lifecycle.disk:data.storage==="file-unavailable"?lifecycle.failure:lifecycle.memory}{data.discarded>0&&<> · {lifecycle.removed}: {data.discarded}</>}</p>
    <div className="owner-panel__filters">
      <button type="button" className="button button--outline" aria-pressed={tab==="open"} onClick={()=>setTab("open")}>{lifecycle.open} ({data.open})</button>
      <button type="button" className="button button--outline" aria-pressed={tab==="resolved"} onClick={()=>setTab("resolved")}>{lifecycle.resolved} ({data.resolved})</button>
      <label className="field-label">{lifecycle.sort}<select value={order} onChange={event=>setOrder(event.target.value)}><option value="latest">{lifecycle.first}</option><option value="oldest">{lifecycle.old}</option><option value="count">{lifecycle.most}</option></select></label>
      <label className="field-label">{copy.filter}
        <input type="search" maxLength={70} value={query} onChange={event => setQuery(event.target.value)} />
      </label>
    </div>
    {!shown.length ? <p role="status">{!data.incidents.length?copy.empty:copy.missing}</p> : <ul className="owner-panel__accounts">
      {shown.map(row => <li key={row.id}><div>
        <strong>{row.operation} · HTTP {row.status}</strong>
        <p>{row.method} · {labels[row.reason]} · {copy.count}: {row.count}</p>
        <p>{copy.latest}: {dateTag(row.lastAt)}{row.count > 1 && <> · {copy.first}: {dateTag(row.firstAt)}</>}</p>
        {row.resolvedAt && <p>{row.state==="resolved"?lifecycle.closedAt:lifecycle.previous}: {dateTag(row.resolvedAt)} · {row.resolution==="owner"?lifecycle.owner:lifecycle.auto}</p>}
        {row.reopenedAt && <p>{lifecycle.reopened}: {dateTag(row.reopenedAt)}</p>}
        <p>{copy.actor}: {row.accountId ? <code>{row.accountId}</code> : copy.unknown}</p>
        <p>{copy.id}: <code>{row.id}</code></p>
      </div><div>
        <button type="button" disabled={disabled} className="button button--outline" onClick={()=>onChange({id:row.id,revision:row.revision,state:row.state==="open"?"resolved":"open"})}>{row.state==="open"?lifecycle.resolve:lifecycle.reopen}</button>
        {row.accountId && <button type="button" className="button button--outline" onClick={() => onAccount(row.accountId!)}>{copy.details}</button>}
      </div></li>)}
    </ul>}
  </section>;
}
