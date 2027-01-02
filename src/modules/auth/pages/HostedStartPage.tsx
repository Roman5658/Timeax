import { PublicNipLookup } from '../../../hosted/PublicNipLookup';
import { ArrowRight, Building2, Factory, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { WorkspacePreview } from "./WorkspacePreview";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PublicHeader, PublicFooter } from "../../../components/PublicExperience";
import {registrationHelpCopy} from "../../../hosted/RegistrationHelp";

export function StartPage({ videoGuides }: { videoGuides?: ReactNode } = {}) {
  const { t, i18n } = useTranslation(), tx = (key: string) => t("publicExperience." + key), help=registrationHelpCopy(i18n.resolvedLanguage);
  return <div className="public-experience"><PublicHeader landing companySearch={<PublicNipLookup />} /><main>
    <section className="public-hero">
      <div className="public-hero-copy"><span className="public-kicker public-hero-brand">Timeax</span><h1>{tx("landingTitle")}</h1>
        <p className="public-hero-lead">{tx("landingLead")}</p>
        <div className="public-hero-actions"><Link className="button button--primary" to="/register">{tx("create")} <ArrowRight size={18} /></Link><Link className="button button--outline" to="/login">{t("common.login")}</Link><Link className="button button--outline public-leader-login" to="/leader/access">{t("factoryEnrollment.leaderLogin")}</Link></div>
      </div>
      <WorkspacePreview id="features" />
    </section>
    <section className="public-section" id="who" aria-labelledby="timeax-who-title">
      <span className="public-kicker">{tx("forTeams")}</span>
      <h2 id="timeax-who-title">{tx("featuresTitle")}</h2>
      <p>{tx("lead")}</p>
      <div className="public-feature-grid">
        <article><Building2 size={22}/><h3>{tx("agencyFeatureTitle")}</h3><p>{tx("agencyFeatureBody")}</p><p>{help.roleNeeds.agency}</p></article>
        <article><Factory size={22}/><h3>{tx("factoryFeatureTitle")}</h3><p>{tx("factoryFeatureBody")}</p><p>{help.roleNeeds.factory}</p></article>
        <article><UserRound size={22}/><h3>{tx("workerFeatureTitle")}</h3><p>{tx("workerFeatureBody")}</p><p>{help.roleNeeds.worker}</p></article>
      </div>
    </section>
    <section className="public-section public-start" aria-labelledby="timeax-start-title">
      <div><span className="public-kicker">{tx("startEyebrow")}</span>
      <h2 id="timeax-start-title">{tx("startTitle")}</h2>
      <p>{tx("startBody")}</p><p>{tx("howTimeaxWorks")}</p></div>
      <Link className="button button--primary" to="/register">{tx("create")} <ArrowRight size={18} /></Link>
    </section>
    {videoGuides && <section className="public-section public-videos" id="video-guides" aria-labelledby="timeax-videos-title">
      <h2 id="timeax-videos-title">{tx("videosTitle")}</h2>
      {videoGuides}
    </section>}
  </main><PublicFooter /></div>;
}
