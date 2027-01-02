import {OwnerSellerSettings,ownerSellerCopy} from './OwnerSellerSettings';
import {OwnerEnterpriseInbox} from './EnterpriseQuote';
import { useEffect, useCallback, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { RegistrationFrame } from "../components/PublicExperience";
import { accountAdminCopy } from "./account-admin-copy";
import { OwnerSupportPanel } from "./OwnerSupportPanel";
import { OwnerIncidentPanel, incidentCopy, type IncidentChange, type IncidentList } from "./OwnerIncidentPanel";
import { OwnerSupportInbox, supportInboxCopy, type SupportRequestChange, type SupportRequestList } from "./OwnerSupportInbox";
import { ownerSupportCopy } from "./owner-support-copy";
import "./account-admin.css";

type WorkerTermsReceipt={version:string;acceptedAt:string;documentSha256:string;method:'worker-terms-checkbox'};
type Account = { id: string; email: string | null; createdAt: string; verified: boolean; termsReceipt?: {version: string; acceptedAt: string} | null; workerTermsReceipts?: WorkerTermsReceipt[] };
type ResetImpact = Partial<Record<"workerAccountsKept" | "payslipsKept" | "worksitesRemoved" | "shiftsRemoved" | "membershipsRemoved" | "payslipsRemoved",number>>;
type Preview = { id: string; email: string; scope: string; canDelete: boolean; token: string | null; reset?: {organizationName?:string;impact:ResetImpact} };
const resetCopy = {
  ru: {note:"Будут удалены агентство и вход его владельца. Работники будут отвязаны, но сохранят свои аккаунты и выданные расчётки.", workerAccountsKept:"Аккаунты работников останутся",payslipsKept:"Выданные расчётки сохранятся",worksitesRemoved:"Площадки будут удалены",shiftsRemoved:"Смены будут удалены",submit:"Удалить агентство и аккаунт"},
  pl: {note:"Agencja i konto jej właściciela zostaną usunięte. Konta pracowników i otrzymane rozliczenia pozostaną.",workerAccountsKept:"Zachowane konta pracowników",payslipsKept:"Zachowane wydane rozliczenia",worksitesRemoved:"Usuwane miejsca pracy",shiftsRemoved:"Usuwane zmiany",submit:"Usuń agencję i konto"},
  uk: {note:"Агентство й обліковий запис його власника буде видалено. Працівники збережуть свої акаунти й отримані розрахункові листки.",workerAccountsKept:"Акаунти працівників залишаться",payslipsKept:"Видані розрахунки залишаться",worksitesRemoved:"Майданчики буде видалено",shiftsRemoved:"Зміни буде видалено",submit:"Видалити агентство й акаунт"},
  en: {note:"The agency and its owner’s login will be deleted. Workers will be detached, but will keep their accounts and issued payslips.",workerAccountsKept:"Worker accounts kept",payslipsKept:"Issued payslips kept",worksitesRemoved:"Worksites removed",shiftsRemoved:"Shifts removed",submit:"Delete agency and account"},
};
const impactKeys = ["membershipsRemoved","payslipsRemoved","workerAccountsKept","payslipsKept","worksitesRemoved","shiftsRemoved"] as const;
const accountResetCopy = {
  ru:{worker:"Аккаунт, прежние связи, смены и личные расчётки этого работника будут удалены.",factory:"Завод и вход владельца будут удалены. Входы других пользователей останутся.",membershipsRemoved:"Связи будут удалены",payslipsRemoved:"Личные расчётки будут удалены",submit:"Удалить полностью"},
  pl:{worker:"Konto, powiązania, zmiany i osobiste rozliczenia pracownika zostaną usunięte.",factory:"Zakład i konto właściciela zostaną usunięte. Konta pozostałych użytkowników pozostaną.",membershipsRemoved:"Usuwane powiązania",payslipsRemoved:"Usuwane rozliczenia",submit:"Usuń na stałe"},
  uk:{worker:"Акаунт, зв’язки, зміни й особисті розрахунки працівника буде видалено.",factory:"Завод і вхід власника буде видалено. Акаунти інших користувачів залишаться.",membershipsRemoved:"Зв’язки буде видалено",payslipsRemoved:"Особисті розрахунки буде видалено",submit:"Видалити повністю"},
  en:{worker:"This worker’s account, memberships, shifts and personal payslips will be deleted.",factory:"The factory and its owner’s login will be deleted. Other user accounts will remain.",membershipsRemoved:"Memberships removed",payslipsRemoved:"Personal payslips removed",submit:"Delete permanently"},
};
type Organization = { id: string; name: string; kind: "agency" | "factory"; state: string; activeMembers: number };
type Summary = { accounts: number; verifiedAccounts: number; agencies: number; factories: number; newAgencies30d: number; testCohortEnabled?: boolean; supportOpen?: number; supportResolved?: number; supportStorage?: string; incidentsOpen?: number; incidentsResolved?: number; incidentsStorage?: string };
type CohortPreview = { accounts: {email: string; kind: "agency"|"factory"|"worker"|"reviewer"}[]; impact: Record<CohortCount, number>; nfcRecoveryRequired: boolean; token: string|null };
const cohortCounts = ["accounts","organizations","shifts","activeCards","cardRecords","connections","placements"] as const;
type CohortCount = typeof cohortCounts[number];
const cohortCopy = {
  ru:{title:"Сброс тестового цикла",check:"Проверить точный список перед сбросом",notice:"Все указанные тестовые аккаунты и данные будут удалены одной операцией. Ключ администратора и почтовый ящик останутся.",hold:"Перед сбросом нужно подтвердить безопасное восстановление NFC-карты. Ключи здесь не отображаются.",confirmed:"Я проверил список и подтверждаю безвозвратное удаление этих данных.",apply:"Удалить перечисленные тестовые данные",accounts:"Входы Timeax",organizations:"Организации",shifts:"Записи смен, включая отменённые",activeCards:"Активные привязки NFC",cardRecords:"Записи привязок NFC",connections:"Подключения",placements:"Назначения"},
  en:{title:"Reset test cycle",check:"Review exact test accounts",notice:"The listed test logins and data will be removed atomically. The owner key and mailbox remain.",hold:"Confirm secure NFC recovery before deleting. No keys are shown here.",confirmed:"I verified the list and confirm permanent deletion of these data.",apply:"Delete the listed test data",accounts:"Timeax logins",organizations:"Organizations",shifts:"Shift records, including cancelled",activeCards:"Active NFC bindings",cardRecords:"NFC binding records",connections:"Connections",placements:"Placements"},
  pl:{title:"Reset cyklu testowego",check:"Sprawdź dokładną listę kont testowych",notice:"Wymienione konta i dane testowe zostaną usunięte w jednej operacji. Klucz administratora i skrzynka pocztowa pozostaną dla Ciebie.",hold:"Przed usunięciem potwierdź bezpieczne odzyskanie NFC. Klucze nie są tu wyświetlane.",confirmed:"Sprawdziłem listę i potwierdzam trwałe usunięcie tych danych.",apply:"Usuń wymienione dane testowe",accounts:"Konta Timeax",organizations:"Organizacje",shifts:"Zapisy zmian, w tym anulowane",activeCards:"Aktywne powiązania NFC",cardRecords:"Zapisy powiązań NFC",connections:"Połączenia",placements:"Przydziały"},
  uk:{title:"Скидання тестового циклу",check:"Перевірити точний список тестових акаунтів",notice:"Зазначені тестові акаунти й дані буде видалено однією операцією. Ключ адміністратора та поштова скринька залишаться.",hold:"Перед видаленням підтвердьте безпечне відновлення NFC. Ключі тут не відображаються.",confirmed:"Я перевірив список і підтверджую остаточне видалення цих даних.",apply:"Видалити зазначені тестові дані",accounts:"Облікові записи Timeax",organizations:"Організації",shifts:"Записи змін, зокрема скасовані",activeCards:"Активні прив'язки NFC",cardRecords:"Записи прив'язок NFC",connections:"Підключення",placements:"Призначення"},
};
type OrganizationKindFilter = "all" | Organization["kind"];
const keyPattern = /^[-_A-Za-z0-9]{43,128}$/;
const summaryMetrics = ["accounts", "verifiedAccounts", "agencies", "factories", "newAgencies30d"] as const;

async function ownerCall<T>(key: string, body: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/timeax/account-admin", {
    method: "POST", cache: "no-store", credentials: "same-origin", redirect: "error", signal,
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json();
  if (!response.ok) throw Error(payload.error);
  return payload as T;
}

export function AccountAdminPage() {
  const { t, i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage ?? "en").split("-")[0] as keyof typeof accountAdminCopy;
  const strings: Record<string, string> = accountAdminCopy[lang] ?? accountAdminCopy.en;
  const resetText = resetCopy[lang] ?? resetCopy.en;
  const accountResetText=accountResetCopy[lang]??accountResetCopy.en;
  const tx = (k: string) => strings[k] ?? strings.unavailable;
  const location = useLocation();
  const requestedSection = new URLSearchParams(location.search).get("section");
  const section = location.pathname.replace(/\/$/, "") === "/super-admin/accounts" ? "users"
    : requestedSection === "seller" ? "seller" : requestedSection === "organizations" ? "organizations" : requestedSection === "incidents" ? "incidents" : requestedSection === "support" ? "support" : "overview";
  const incidentText = incidentCopy[lang] ?? incidentCopy.en;
  const supportText = supportInboxCopy[lang] ?? supportInboxCopy.en;
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const sectionRef = useRef(section);
  sectionRef.current = section;
  const [draftKey, setDraftKey] = useState("");
  const [key, setKey] = useState("");
  const quoteCommand=useCallback(<T,>(body:object,signal?:AbortSignal)=>ownerCall<T>(key,body,signal),[key]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [incidents, setIncidents] = useState<IncidentList | null>(null);
  const [supportRequests, setSupportRequests] = useState<SupportRequestList | null>(null);
  const [organizations, setOrganizations] = useState<Organization[] | null>(null);
  const [organizationName, setOrganizationName] = useState("");
  const [organizationKind, setOrganizationKind] = useState<OrganizationKindFilter>("all");
  const [organizationState, setOrganizationState] = useState("all");
  const [cursor, setCursor] = useState<{ section: string; after: string } | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [draftSearch, setDraftSearch] = useState("");
  const [search, setSearch] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [cohort, setCohort] = useState<CohortPreview | null>(null);
  const [cohortConfirmed, setCohortConfirmed] = useState(false);
  const [cohortDone, setCohortDone] = useState(false);
  const cohortText = cohortCopy[lang] ?? cohortCopy.en;
  const [supportId,setSupportId]=useState<string>();
  const [busy, setBusy] = useState(false);
  const [listBusy, setListBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [listError, setListError] = useState("");
  const [revision, refresh] = useState(0);
  const after = cursor?.section === section ? cursor.after : null;
  const date = new Intl.DateTimeFormat(lang, { dateStyle: "medium" });
  const acceptanceDate = new Intl.DateTimeFormat(lang,{dateStyle:"medium",timeStyle:"long",timeZone:"Europe/Warsaw"});
  const number = new Intl.NumberFormat(lang);
  const normalizeOrganizationName = (value: string) => value.trim().normalize("NFKC").toLocaleLowerCase(lang);
  const nameFilter = normalizeOrganizationName(organizationName);
  const organizationStates = Array.from(new Set(["active", "suspended", "closed", ...(organizations?.map(o => o.state) ?? []), ...(organizationState !== "all" ? [organizationState] : [])]));
  const filteredOrganizations = organizations?.filter(o =>
    (!nameFilter || normalizeOrganizationName(o.name).includes(nameFilter))
    && (organizationKind === "all" || o.kind === organizationKind)
    && (organizationState === "all" || o.state === organizationState)
  );
  const filtersActive = !!nameFilter || organizationKind !== "all" || organizationState !== "all";

  function clearOrganizationFilters() {
    setOrganizationName(""); setOrganizationKind("all"); setOrganizationState("all");
  }

  function lock() {
    setDraftKey(""); setKey(""); setSummary(null); setAccounts(null); setOrganizations(null); setIncidents(null); setSupportRequests(null);
    setCursor(null); setNext(null); setDraftSearch(""); setSearch(null);
    setPreview(null); setCohort(null); setCohortConfirmed(false); setCohortDone(false); setListBusy(false); setListError(""); setStatus("");
    clearOrganizationFilters();
    setSupportId(undefined);
  }

  useEffect(() => {
    setPreview(null); setCohort(null); setCohortConfirmed(false); setStatus("");
    setCursor(null); setSearch(null); setDraftSearch("");
    setSupportId(undefined);
  }, [section]);

  useEffect(() => { if (preview) previewHeading.current?.focus(); }, [preview]);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const { signal } = controller;
    setListBusy(true);
    setListError("");
    setNext(null);
    async function load() {
      try {
        if (section === "overview" || section === "seller") {
          const value = await ownerCall<Summary>(key, { action: "summary" }, signal);
          if (!signal.aborted) setSummary(value);
        } else if (section === "incidents") {
          const value = await ownerCall<IncidentList>(key, { action: "incidents" }, signal);
          if (!signal.aborted) setIncidents(value);
        } else if (section === "support") {
          const value = await ownerCall<SupportRequestList>(key, { action: "support-requests" }, signal);
          if (!signal.aborted) setSupportRequests(value);
        } else if (section === "organizations") {
          const value = await ownerCall<{ organizations: Organization[]; next: string | null }>(key, { action: "organizations", after }, signal);
          if (!signal.aborted) { setOrganizations(value.organizations); setNext(value.next); }
        } else {
          const value = await ownerCall<{ accounts: Account[]; next: string | null }>(key, { action: "list", after, search }, signal);
          if (!signal.aborted) { setAccounts(value.accounts); setNext(value.next); }
        }
      } catch (error) {
        if (signal.aborted) return;
        if ((error as Error).message === "denied") { lock(); setStatus("denied"); }
        else { setAccounts(null); setOrganizations(null); setIncidents(null); setSupportRequests(null); setListError("unavailable"); }
      } finally { if (!signal.aborted) setListBusy(false); }
    }
    void load();
    return () => controller.abort();
  }, [key, section, after, search, revision]);

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setStatus("");
    try { await task(); }
    catch (error) {
      const reason = (error as Error).message;
      if (reason === "denied") lock();
      setStatus(["admin-not-configured", "denied", "blocked", "changed", "wait", "missing"].includes(reason) ? reason : "unavailable");
    } finally { setBusy(false); }
  }

  function unlock(e: FormEvent) {
    e.preventDefault();
    if (!keyPattern.test(draftKey)) return;
    void run(async () => {
      const value = await ownerCall<Summary>(draftKey, { action: "summary" });
      setSummary(value);
      setKey(draftKey);
      setDraftKey("");
    });
  }

  function changeSupportRequest(value:SupportRequestChange) {
    void run(async()=>{
      try{setSupportRequests(await ownerCall<SupportRequestList>(key, { action:"support-request-state",...value }))}
      catch(error){refresh(n=>n+1);throw error}
    });
  }

  function changeIncident(value:IncidentChange) {
    void run(async()=>{
      try{setIncidents(await ownerCall<IncidentList>(key, { action:"incident-state",...value }))}
      catch(error){refresh(n=>n+1);throw error}
    });
  }

  async function review(id: string) {
    setSupportId(undefined);
    setPreview(null);
    const result = await ownerCall<Preview>(key, { action: "preview", id });
    if (sectionRef.current === "users") setPreview(result);
  }

  async function remove(item: Preview) {
    if (!item.token) return;
    const result = await ownerCall<{ state: string; id: string }>(key, { action: "delete-test-account", token: item.token, confirmed:true });
    if (result.state !== "deleted" || result.id !== item.id) throw Error("unavailable");
    setAccounts(items => items?.filter(a => a.id !== result.id) ?? null);
    setPreview(null); setStatus("deleted");
    refresh(n => n + 1);
  }

  function goTo(after: string | null) {
    setSupportId(undefined);
    setPreview(null); setStatus("");
    setCursor(after ? { section, after } : null);
  }

  if (!key) return <RegistrationFrame title={tx("panel")} lead={tx("panelLead")} back="/">
    <form className="auth-form" onSubmit={unlock}>
      <label className="field-label">{tx("key")}
        <input type="password" autoComplete="off" spellCheck={false} value={draftKey} onChange={e => setDraftKey(e.target.value.trim())} disabled={busy} required maxLength={128} />
      </label>
      <button className="button button--primary" disabled={busy || !keyPattern.test(draftKey)}>{tx("enter")}</button>
    </form>
    {status && <p role="alert">{tx(status)}</p>}
  </RegistrationFrame>;

  const controlsDisabled = busy || listBusy;
  const showPaging = ["organizations", "users"].includes(section) && !listError && (after || next);
  return <div className="owner-panel">
    <aside className="owner-panel__sidebar">
      <Link to="/" className="owner-panel__brand">Timeax</Link>
      <p>{tx("panel")}</p>
      <nav aria-label={tx("panel")}>
        <Link to="/super-admin" aria-current={section === "overview" ? "page" : undefined}>{tx("overview")}</Link>
        <Link to="/super-admin?section=organizations" aria-current={section === "organizations" ? "page" : undefined}>{tx("organizations")}</Link>
        <Link to="/factory/review" target="_blank" rel="noopener noreferrer">{t("factoryIndependent.pendingQueue")}</Link>
        <Link to="/super-admin?section=seller" aria-current={section === "seller" ? "page" : undefined}>{ownerSellerCopy(lang).title}</Link>
        <Link to="/super-admin/accounts" aria-current={section === "users" ? "page" : undefined}>{tx("users")}</Link>
        <Link to="/super-admin?section=support" aria-current={section === "support" ? "page" : undefined}>{supportText.title}{summary?.supportOpen?` (${summary.supportOpen})`:""}</Link>
        <Link to="/super-admin?section=incidents" aria-current={section === "incidents" ? "page" : undefined}>{incidentText.title}{summary?.incidentsOpen?` (${summary.incidentsOpen})`:""}</Link>
      </nav>
      <button type="button" className="button button--outline" disabled={busy} onClick={lock}>{tx("lock")}</button>
    </aside>
    <main className="owner-panel__content">
      <div className="owner-panel__leaf" key={section}>
        <header className="owner-panel__heading">
          <h1>{section === "incidents" ? incidentText.title : section === "support" ? supportText.title : section === "seller" ? ownerSellerCopy(lang).title : tx(section)}</h1>
          <button type="button" className="button button--outline" disabled={controlsDisabled} onClick={() => refresh(n => n + 1)}>{tx("refresh")}</button>
        </header>
        {(section==="overview"||section==="organizations")&&<OwnerEnterpriseInbox lang={lang} run={quoteCommand}/>}
        {listBusy && <p role="status">{tx("loading")}</p>}
        {listError && <p role="alert">{tx(listError)}</p>}
        {section === "seller" && !listBusy && !listError && summary && <OwnerSellerSettings lang={lang}/>}
        {section === "incidents" && !listError && incidents && <OwnerIncidentPanel data={incidents} lang={lang} onAccount={setSupportId} onChange={changeIncident} disabled={controlsDisabled} />}
        {section === "support" && !listError && supportRequests && <OwnerSupportInbox data={supportRequests} lang={lang} onAccount={setSupportId} onChange={changeSupportRequest} disabled={controlsDisabled} />}
        {!listError && section === "overview" && summary && <>
          <dl className="owner-panel__stats">
            {summaryMetrics.map(k => <div key={k} className="owner-panel__card">
              <dt>{k==="agencies"||k==="factories"||k==="newAgencies30d"?<Link to="/super-admin?section=organizations">{tx("metric-"+k)}</Link>:<Link to="/super-admin/accounts">{tx("metric-"+k)}</Link>}</dt><dd>{number.format(summary[k])}</dd>
            </div>)}
          </dl>
          <p>{tx("statsScope")}</p>
          {(summary.supportOpen!==undefined||summary.incidentsOpen!==undefined)&&<dl className="owner-panel__stats">
            {summary.supportOpen!==undefined&&<div className="owner-panel__card">
              <dt><Link to="/super-admin?section=support">{supportText.title}</Link></dt>
              <dd>{number.format(summary.supportOpen)}</dd>
              <p>{supportText.open} · {summary.supportStorage==="file"?supportText.disk:summary.supportStorage==="file-unavailable"?supportText.failure:supportText.memory}</p>
            </div>}
            {summary.incidentsOpen!==undefined&&<div className="owner-panel__card">
              <dt><Link to="/super-admin?section=incidents">{incidentText.title}</Link></dt>
              <dd>{number.format(summary.incidentsOpen)}</dd>
              <p>{incidentText.title} · {summary.incidentsStorage}</p>
            </div>}
          </dl>}
        </>}
        {section === "organizations" && !listError && organizations && <section className="owner-panel__card" aria-label={tx("organizations")}>
          <div className="owner-panel__filters">
            <label className="field-label">{tx("orgSearch")}
              <input type="search" maxLength={120} value={organizationName} onChange={e => setOrganizationName(e.target.value)} />
            </label>
            <label className="field-label">{tx("orgKind")}
              <select value={organizationKind} onChange={e => setOrganizationKind(e.target.value as OrganizationKindFilter)}>
                <option value="all">{tx("orgAll")}</option>
                <option value="agency">{tx("agency")}</option>
                <option value="factory">{tx("factory")}</option>
              </select>
            </label>
            <label className="field-label">{tx("orgState")}
              <select value={organizationState} onChange={e => setOrganizationState(e.target.value)}>
                <option value="all">{tx("orgAll")}</option>
                {organizationStates.map(state => <option value={state} key={state}>{strings["org-" + state] ?? state}</option>)}
              </select>
            </label>
            {filtersActive && <button type="button" className="button button--outline" onClick={clearOrganizationFilters}>{tx("orgClearFilters")}</button>}
          </div>
          <p className="muted-copy">{tx("orgFilterScope")}</p>
          {!listBusy && <p role="status">{tx("orgShown")}: {number.format(filteredOrganizations?.length ?? 0)} / {number.format(organizations.length)}</p>}
          {!organizations.length && !listBusy && <p>{tx("emptyOrganizations")}</p>}
          {!!organizations.length && !filteredOrganizations?.length && !listBusy && <p>{tx("orgNoMatches")}</p>}
          <ul className="owner-panel__accounts">{filteredOrganizations?.map(o => <li key={o.id}>
            <div><strong>{o.name}</strong><p>{tx(o.kind)} · {strings["org-" + o.state] ?? o.state}</p></div>
            <p>{tx("activeMembers")}: {number.format(o.activeMembers)}</p>
          </li>)}</ul>
          <div className="owner-panel__review-links">
            <Link to="/factory/review" target="_blank" rel="noopener noreferrer">{tx("factoryReviewLink")}</Link>
            <p className="muted-copy">{tx("factoryReviewAccess")}</p>
          </div>
        </section>}
        {section === "users" && <>
          {summary?.testCohortEnabled===true&&!cohortDone&&<section className="notice-box owner-panel__leaf" aria-labelledby="owner-cohort-title">
            <h2 id="owner-cohort-title">{cohortText.title}</h2>
            <p>{cohortText.notice}</p>
            <button type="button" className="button button--outline" disabled={controlsDisabled} onClick={() => void run(async()=>{
              setCohort(null); setCohortConfirmed(false); setPreview(null);
              const result=await ownerCall<CohortPreview>(key,{action:"preview-test-cohort"});
              if(sectionRef.current==="users")setCohort(result);
            })}>{cohortText.check}</button>
            {cohort&&<>
              <ul>{cohort.accounts.map(a=><li key={a.email}>{a.email}</li>)}</ul>
              <ul>{cohortCounts.map(k=><li key={k}>{cohortText[k]}: {number.format(cohort.impact[k])}</li>)}</ul>
              {cohort.nfcRecoveryRequired&&<p role="status">{cohortText.hold}</p>}
              {cohort.token&&!cohort.nfcRecoveryRequired&&<>
                <label className="field-label"><span>{cohortText.confirmed}</span><input type="checkbox" checked={cohortConfirmed} disabled={controlsDisabled} onChange={e=>setCohortConfirmed(e.target.checked)} /></label>
                <button type="button" className="button button--primary" disabled={controlsDisabled||!cohortConfirmed} onClick={()=>void run(async()=>{
                  if(!cohort.token||!cohortConfirmed)return;
                  setCohort(null);setCohortConfirmed(false);
                  const result=await ownerCall<{state:string;count:number}>(key,{action:"delete-test-cohort",token:cohort.token,confirmed:true});
                  if(result.state!=="deleted"||result.count!==cohort.impact.accounts)throw Error("unavailable");
                  setCohortDone(true);setStatus("deleted");refresh(n=>n+1);
                })}>{cohortText.apply}</button>
              </>}
            </>}
          </section>}
          <form className="owner-panel__search" onSubmit={e => {
            e.preventDefault(); goTo(null); setSearch(draftSearch.trim() || null); refresh(n => n + 1);
          }}>
            <label className="field-label">{tx("searchLabel")}
              <input type="search" maxLength={254} value={draftSearch} onChange={e => setDraftSearch(e.target.value)} />
            </label>
            <button className="button button--outline" disabled={controlsDisabled}>{tx("search")}</button>
          </form>
          {!listError && accounts && <section className="owner-panel__card" aria-label={tx("users")}>
            <p>{tx("usersLead")}</p>
            {!accounts.length && <p>{tx("empty")}</p>}
            <ul className="owner-panel__accounts">{accounts.map(a => <li key={a.id}>
              <div>
                <strong>{a.email || a.id}</strong>
                <p>{tx(a.verified ? "verified" : "unverified")}{Number.isFinite(Date.parse(a.createdAt)) ? " · " + date.format(new Date(a.createdAt)) : ""}</p>
                {a.termsReceipt&&<p>{tx("termsAccepted")}: <Link to={"/terms/"+a.termsReceipt.version}>{a.termsReceipt.version}</Link> · {acceptanceDate.format(new Date(a.termsReceipt.acceptedAt))} · {tx("termsMethod")}</p>}
                {a.workerTermsReceipts?.map(receipt=><details key={receipt.version}>
                  <summary>{tx("workerTermsAccepted")}: {receipt.version} · {acceptanceDate.format(new Date(receipt.acceptedAt))}</summary>
                  <p><Link to={'/terms/'+receipt.version}>{tx("workerTermsDocument")}</Link> · {tx("workerTermsMethod")}</p>
                  <p>SHA-256: <code style={{overflowWrap:'anywhere'}}>{receipt.documentSha256}</code></p>
                </details>)}
              </div>
              <div className="form-actions">
                <button type="button" className="button button--outline" disabled={controlsDisabled} aria-pressed={supportId===a.id} onClick={()=>{setPreview(null);setSupportId(a.id)}}>
                  {(ownerSupportCopy[lang]??ownerSupportCopy.en).open}
                </button>
                <button type="button" className="button button--outline" disabled={controlsDisabled} onClick={() => void run(() => review(a.id))}>{tx("review")}</button>
              </div>
            </li>)}</ul>
          </section>}
        </>}
        {showPaging && <div className="owner-panel__pages">
          {after && <button type="button" className="button button--outline" disabled={controlsDisabled} onClick={() => goTo(null)}>{tx("first")}</button>}
          {next && <button type="button" className="button button--outline" disabled={controlsDisabled} onClick={() => goTo(next)}>{tx("next")}</button>}
        </div>}
        {(section==="users"||section==="incidents"||section==="support")&&supportId&&<OwnerSupportPanel key={supportId} accountId={supportId} lang={lang} call={async <T,>(body:object,signal?:AbortSignal)=>{
         try{return await ownerCall<T>(key,body,signal)}catch(e){
          if(!signal?.aborted&&e instanceof Error&&e.message==="denied"){lock();setStatus("denied")}
          throw e;
         }
        }} onClose={()=>setSupportId(undefined)}/>}
        {section === "users" && preview && <section className="notice-box owner-panel__leaf" aria-labelledby="owner-preview-title">
          <h2 tabIndex={-1} ref={previewHeading} id="owner-preview-title">{tx("confirmTitle")}</h2>
          <p>{preview.email}</p>
          {preview.reset ? <>
            {preview.reset.organizationName&&<p><strong>{preview.reset.organizationName}</strong></p>}
            <p>{preview.scope==="test-worker"?accountResetText.worker:preview.scope==="test-factory"?accountResetText.factory:resetText.note}</p>
            <ul>{impactKeys.map(k=>{const count=preview.reset?.impact[k];return count===undefined?null:<li key={k}>{k==="membershipsRemoved"||k==="payslipsRemoved"?accountResetText[k]:resetText[k]}: {number.format(count)}</li>})}</ul>
            {preview.canDelete && preview.token && <button type="button" className="button button--primary" disabled={controlsDisabled} onClick={() => void run(() => remove(preview))}>{accountResetText.submit}</button>}
          </> : <p>{tx(preview.scope)}</p>}
          {!preview.reset && preview.canDelete && preview.token && <button type="button" className="button button--primary" disabled={controlsDisabled} onClick={() => void run(() => remove(preview))}>{accountResetText.submit}</button>}
          <button type="button" className="button button--outline" disabled={busy} onClick={() => { setPreview(null); }}>{t("common.close")}</button>
        </section>}
        {status && <p role={status === "deleted" ? "status" : "alert"}>{tx(status)}</p>}
      </div>
    </main>
  </div>;
}
