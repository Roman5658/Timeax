import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { LegalLink } from "../../../components/PublicExperience";
import { useTranslation } from "react-i18next";
import { createWorkingRegistrationClient, isCanonicalEmailOrigin, isEmailIdentityOrigin, validEmail, validOtp, type AccessContext } from "../registration/contract/registration-client";
import {browserStorage,clearRegistrationDraft,normalizeEmailCode,readRegistrationDraft,RESEND_COOLDOWN_SECONDS,saveRegistrationDraft} from "../../../hosted/registration-help";
import {SupportLink} from "../../../hosted/RegistrationHelp";

const codeErrorNotice=(notice:string)=>notice==="invalid"||notice==="verifyUnavailable";
const publicCodeCopy={
  pl:{unavailable:"Nie można teraz poprosić o kod.",retry:"Spróbuj ponownie"},
  ru:{unavailable:"Сейчас нельзя запросить код.",retry:"Попробовать ещё раз"},
  uk:{unavailable:"Зараз не можна запросити код.",retry:"Спробувати ще раз"},
  en:{unavailable:"You can't request a code right now.",retry:"Try again"},
} as const;

export function StagingSessionPanel({ onChanged, purpose = "enrollment", audience = "agency", guided = false, signup = false, simple = signup, termsHref }: { termsHref?: string; simple?: boolean; signup?: boolean; guided?: boolean; onChanged: () => void; purpose?: "enrollment" | "existing"; audience?: "agency" | "worker" | "workspace" }) {
  const {t,i18n}=useTranslation();
  const canonical=isCanonicalEmailOrigin(window.location.origin);
  const language=(i18n.resolvedLanguage??i18n.language??"pl").split("-")[0];
  const publicCopy=publicCodeCopy[language as keyof typeof publicCodeCopy]??publicCodeCopy.en;
  const emailIdentity=isEmailIdentityOrigin(window.location.origin);
  const client = useMemo(() => window.location.protocol === "https:" || emailIdentity ? createWorkingRegistrationClient(window.location.origin, window.fetch.bind(window), purpose) : undefined, [purpose,emailIdentity]);
  const sessionText = (key: string) => t(simple && ["accepted","enterCode","verified","logout"].includes(key) ? "publicSignup."+key : audience === "workspace" && key === "verified" ? "localWorkspace.sessionVerified" : audience === "workspace" && key === "scope" ? "localWorkspace.sessionScope" : audience === "worker" && key === "verified" ? "workerJoin.sessionVerified" : audience === "worker" && key === "scope" ? "workerJoin.sessionScope" : (purpose === "existing" ? "existingSession." : "stagingSession.") + (otpLength === 8 && (key === "code" || key === "enterCode") ? key + "8" : key));
  const [scope, setScope] = useState<AccessContext>();
  const [busy, setBusy] = useState(true);
  const [resendCooldown,setResendCooldown] = useState(0);
  const draftKey="timeax-auth-email-draft-"+purpose;
  const [email, setEmailState] = useState(()=>readRegistrationDraft(browserStorage('session'),draftKey).email??"");
  const setEmail=(value:string)=>{setEmailState(value);saveRegistrationDraft(browserStorage('session'),draftKey,{email:value.trim()});};
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("checking");
  const pendingForPurpose=(value:AccessContext|undefined)=>Boolean(value?.capabilities.verify&&(!emailIdentity||!value.emailChallengeFlow||value.emailChallengeFlow===(purpose==='existing'?'login':'registration')));
  const operation = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    if (!client) { setBusy(false); setNotice("closed"); return () => { mounted.current = false; }; }
    const request = new AbortController(); operation.current = request;
    void client.context(request.signal).then(result => {
      if (!mounted.current || request.signal.aborted) return;
      setScope(result); setNotice(result?.state === "verified" ? "verified" : pendingForPurpose(result) ? "enterCode" : result?.capabilities.login ? "ready" : "closed");
    }).finally(() => {
      if (operation.current === request) operation.current = null;
      if (mounted.current && !request.signal.aborted) setBusy(false);
    });
    return () => { mounted.current = false; operation.current?.abort(); operation.current = null; };
  }, [client]);
  async function act(action: "send" | "verify" | "check" | "logout") {
    if (!client || operation.current) return;
    const request = new AbortController(); operation.current = request; setBusy(true);
    try {
      let message = "closed";
      if (action === "send") message = await client.sendCode(email.trim(), request.signal) === "accepted" ? "accepted" : "closed";
      if (action === "verify") {
        const result = await client.verifyCode(email.trim(), code, request.signal);
        message = result === "verified" ? "verified" : result === "invalid" ? "invalid" : "verifyUnavailable";
      }
      if (action === "logout") await client.logout(request.signal);
      const result = await client.context(request.signal);
      if (!mounted.current || request.signal.aborted) return;
      if (result || !codeErrorNotice(message)) setScope(result);
      if (action === "check" || action === "logout") message = result?.state === "verified" ? "verified" : pendingForPurpose(result) ? "enterCode" : result?.capabilities.login ? "ready" : "closed";
      setNotice(message);
      if (!codeErrorNotice(message)) onChanged();
      if (action === "send" && message === "accepted") setResendCooldown(RESEND_COOLDOWN_SECONDS);
      if (message === "verified" || action === "logout") clearRegistrationDraft(browserStorage('session'),draftKey);
      if (action === "verify" || action === "logout") setCode("");
    } finally {
      if (operation.current === request) operation.current = null;
      if (mounted.current && !request.signal.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    if (scope?.state !== "verified") return;
    const delay = Math.max(1, Date.parse(scope.session.expiresAt) - Date.parse(scope.session.serverTime) + 50);
    const timer = window.setTimeout(() => void act("check"), delay);
    return () => window.clearTimeout(timer);
  }, [scope]);
  const verified = scope?.state === "verified";
  const invalidCode = notice === "invalid";
  const codeError = codeErrorNotice(notice);
  const otpLength = scope?.otpLength ?? 6;
  const awaitingCode=pendingForPurpose(scope);
  // A verified backend capability enables the form; a failed check is recoverable, not an inert form.
  const checkingInitially=busy&&!scope&&notice==="checking";
  const showForm=!verified&&(!canonical||checkingInitially||awaitingCode||scope?.capabilities.login===true);
  const effectiveNotice=!simple&&busy?"checking":notice;
  const showNotice=!codeError&&(canonical
    ?effectiveNotice!=="ready"&&(effectiveNotice!=="checking"||!showForm)
    :!simple||!["checking","ready"].includes(notice));
  const offerRetry=canonical?!busy&&!verified&&(notice==="closed"||!showForm):!simple||(!scope&&!busy);
  const wasAwaitingCode=useRef(false);
  useEffect(()=>{
    // Entering the code step (including after a reload) starts the visible
    // resend countdown; a failed verify must not restart it.
    if(awaitingCode&&!wasAwaitingCode.current)setResendCooldown(RESEND_COOLDOWN_SECONDS);
    wasAwaitingCode.current=awaitingCode;
  },[awaitingCode]);
  useEffect(()=>{
    if(resendCooldown<=0)return;
    const timer=window.setTimeout(()=>setResendCooldown(n=>Math.max(0,n-1)),1000);
    return()=>window.clearTimeout(timer);
  },[resendCooldown]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && (emailIdentity || validEmail(email.trim())) && awaitingCode && validOtp(code, otpLength)) void act("verify");
    else if (!busy && !awaitingCode && validEmail(email.trim()) && scope?.capabilities.login) void act("send");
  }
  if (simple && verified) return null;
  return <section aria-label={sessionText("title")} className="registration-session">
    {!simple && <h2>{sessionText("title")}</h2>}
    {showNotice&&<p className="notice-box" role="status" data-testid="session-status">{canonical&&effectiveNotice==="closed"?publicCopy.unavailable:sessionText(effectiveNotice)}</p>}
    {!guided&&<p className="muted-copy">{sessionText("scope")}</p>}
    {showForm && <form className="auth-form" onSubmit={submit} aria-busy={busy}>
      {!guided&&<p className="muted-copy">{t("publicExperience.codePurpose")}</p>}
      {termsHref&&<p className="muted-copy" id="agency-email-use">{t("publicSignup.agencyEmailUse")}</p>}
      <div className={simple?"public-legal-links":"muted-copy"} id="enrollment-privacy">
        {!simple&&<>{t("hostedPrivacy.beforeEmail")}{" "}</>}
        {termsHref&&<LegalLink kind="terms" to={termsHref}/>}
        <LegalLink kind="privacy" to={simple?"/privacy#privacy-access":"/privacy"}/>
      </div>
      <label className="field-label" htmlFor="enrollment-email"><span>{sessionText("email")}</span>
        <input id="enrollment-email" aria-describedby={termsHref?"agency-email-use":"enrollment-privacy"} type="email" autoComplete="email" maxLength={254} value={email} disabled={busy} onChange={e => setEmail(e.target.value)} required={!emailIdentity || !awaitingCode} />
      </label>
      {awaitingCode && <label className="field-label" htmlFor="enrollment-code"><span>{sessionText("code")}</span>
        <input id="enrollment-code" inputMode="numeric" autoComplete="one-time-code" aria-invalid={invalidCode||undefined} aria-describedby={codeError?"enrollment-code-error":undefined} pattern={"[0-9]{" + otpLength + "}"} minLength={otpLength} maxLength={otpLength+8} value={code} disabled={busy} onChange={e => setCode(normalizeEmailCode(e.target.value))} required={!emailIdentity || !awaitingCode} />
      </label>}
      {codeError&&<><p className="notice-box" id="enrollment-code-error" role="alert" data-testid="session-status">{t(invalidCode?"publicSignup.invalidEmailCode":"publicSignup.verifyEmailUnavailable")}</p><SupportLink/></>}
      <button className="button button--primary button--full" type="submit"
        disabled={busy || (awaitingCode ? !validOtp(code, otpLength) || !emailIdentity && !validEmail(email.trim()) : !scope?.capabilities.login || !validEmail(email.trim()))}>
        {sessionText(awaitingCode ? "verifyAction" : "sendAction")}
      </button>
      {emailIdentity && awaitingCode && (!canonical||scope?.capabilities.login===true) &&
        <button type="button" className="button button--outline button--full" disabled={busy || resendCooldown>0 || !validEmail(email.trim())} onClick={() => void act("send")}>
          {termsHref?t("publicSignup.resendAgencyCode"):sessionText("sendAction")}{resendCooldown>0?" ("+resendCooldown+")":""}
        </button>}
    </form>}
    {guided&&!simple&&!verified&&(!canonical||showForm)&&<details className="enrollment-code-help"><summary>{t("publicExperience.codesHelp")}</summary><p>{t("publicExperience.codePurpose")}</p></details>}
    {offerRetry&&<><button className="button button--outline button--full" type="button" disabled={busy} onClick={() => void act("check")}>{canonical?publicCopy.retry:simple?t("publicSignup.retry"):sessionText("recheck")}</button>{notice==="closed"&&<SupportLink/>}</>}
    {verified && scope.capabilities.logout && <button className="button button--outline button--full" type="button" disabled={busy} onClick={() => void act("logout")}>{sessionText("logout")}</button>}
  </section>;
}
