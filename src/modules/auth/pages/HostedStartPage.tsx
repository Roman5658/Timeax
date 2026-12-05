import { ArrowRight } from "lucide-react";
import { WorkspacePreview } from "./WorkspacePreview";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PublicHeader, PublicFooter } from "../../../components/PublicExperience";

export function StartPage() {
  const { t } = useTranslation(), tx = (key: string) => t("publicExperience." + key);
  return <div className="public-experience"><PublicHeader landing /><main>
    <section className="public-hero">
      <div className="public-hero-copy"><span className="public-kicker public-hero-brand">Timeax</span><h1>{tx("landingTitle")}</h1>
        <p className="public-hero-lead">{tx("landingLead")}</p>
        <div className="public-hero-actions"><Link className="button button--primary" to="/register">{tx("create")} <ArrowRight size={18} /></Link><Link className="button button--outline" to="/login">{t("common.login")}</Link></div>
      </div>
      <WorkspacePreview id="features" />
    </section>
    <section className="public-section public-how" id="how-it-works" aria-labelledby="timeax-how-title">
      <h2 id="timeax-how-title">{t("nav.howItWorks")}</h2>
      <p>{tx("howTimeaxWorks")}</p>
      <h3>{tx("featuresTitle")}</h3>
      {(["worker","agency","factory"] as const).map(role => (
        <p key={role}><strong>{tx(role+"FeatureTitle")}:</strong> {tx(role+"FeatureBody")}</p>
      ))}
    </section>
  </main><PublicFooter /></div>;
}
