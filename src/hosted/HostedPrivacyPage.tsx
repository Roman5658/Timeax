import { useEffect } from "react";
import detail from "../shared/legal/hosted-privacy-detail.json";
import { hostedOperator, hostedSupportEmail } from "../shared/legal/hosted-operator";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PublicFooter, PublicHeader } from "../components/PublicExperience";

export function HostedPrivacyPage() {
  const { t } = useTranslation();
  const {hash}=useLocation();
  useEffect(()=>{if(/^#privacy-[a-z-]+$/.test(hash))document.getElementById(hash.slice(1))?.scrollIntoView()},[hash]);
  return <div className="public-experience">
    <PublicHeader />
    <main className="public-section public-policy">
      <h1 id="privacy-access">{t("hostedPrivacy.title")}</h1>
      <HostedPrivacyContent />
    </main>
    <PublicFooter />
  </div>;
}

export function HostedPrivacyContent() {
  const {t,i18n} = useTranslation();
  const base = i18n.resolvedLanguage?.toLowerCase().split("-")[0];
  const language = base==="pl"||base==="ru"||base==="uk" ? base : "en";
  const text = (key: string) => t("hostedPrivacy." + key);
  return <>
      <p>{text("accessBody")}</p>
      {hostedOperator && <section id="privacy-operator">
        <h2>{text("responsibilityTitle")}</h2><address>{hostedOperator.name}<br/>{hostedOperator.address.map(line=><span key={line}>{line}<br/></span>)}{hostedOperator.registerLine}<br/><a href={"mailto:"+hostedSupportEmail}>{hostedSupportEmail}</a></address>
      </section>}
      {["responsibility", "data", "recipients", "records", "factory", "storage", "requests"].map(key => <section key={key} id={"privacy-" + key}>
        <h2>{text(key + "Title")}</h2><p>{text(key + "Body")}</p>
        {key==="requests" && <a href={"mailto:"+hostedSupportEmail}>{hostedSupportEmail}</a>}
      </section>)}
      {detail[language].map(([key,title,body]) => <section key={key} id={"privacy-detail-" + key}>
        <h2>{title}</h2><p>{body}</p>
      </section>)}
  </>;
}

export function HostedSupportContent(){
  const {i18n}=useTranslation();
  const base=i18n.resolvedLanguage?.toLowerCase().split("-")[0];
  const language=base==="pl"||base==="ru"||base==="uk"?base:"en";
  return <><p>{detail[language].find(([key])=>key==="help")?.[2]}</p><a href={"mailto:"+hostedSupportEmail}>{hostedSupportEmail}</a></>;
}
