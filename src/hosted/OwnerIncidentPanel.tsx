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
};
export type IncidentList = { storage: "process"; retentionHours: number; maxRows: number; incidents: Incident[] };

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

export function OwnerIncidentPanel({ data, lang, onAccount }: { data: IncidentList; lang: keyof typeof incidentCopy; onAccount: (id: string) => void }) {
  const copy = incidentCopy[lang] ?? incidentCopy.en;
  const labels = reasonCopy[lang] ?? reasonCopy.en;
  const [query, setQuery] = useState("");
  const filter = query.trim().toLowerCase();
  const shown = data.incidents.filter(row => !filter || [row.operation, row.method, row.status, row.accountId, row.id].some(value => String(value ?? "").toLowerCase().includes(filter)));
  const date = new Intl.DateTimeFormat(lang, { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Warsaw" });
  return <section className="owner-panel__card" aria-label={copy.title}>
    <p>{copy.scope}</p>
    {!data.incidents.length ? <p role="status">{copy.empty}</p> : <>
      <label className="field-label">{copy.filter}
        <input type="search" maxLength={70} value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      {!shown.length ? <p role="status">{copy.missing}</p> : <ul className="owner-panel__accounts">
        {shown.map(row => <li key={row.id}><div>
          <strong>{row.operation} · HTTP {row.status}</strong>
          <p>{row.method} · {labels[row.reason]} · {copy.count}: {row.count}</p>
          <p>{copy.latest}: <time dateTime={row.lastAt}>{date.format(new Date(row.lastAt))}</time>{row.count > 1 && <> · {copy.first}: <time dateTime={row.firstAt}>{date.format(new Date(row.firstAt))}</time></>}</p>
          <p>{copy.actor}: {row.accountId ? <code>{row.accountId}</code> : copy.unknown}</p>
          <p>{copy.id}: <code>{row.id}</code></p>
        </div>{row.accountId && <button type="button" className="button button--outline" onClick={() => onAccount(row.accountId!)}>{copy.details}</button>}</li>)}
      </ul>}
    </>}
  </section>;
}
