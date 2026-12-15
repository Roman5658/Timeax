import { PublicNipLookup } from '../../../hosted/PublicNipLookup';
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { WorkspacePreview } from "./WorkspacePreview";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PublicHeader, PublicFooter } from "../../../components/PublicExperience";

export function StartPage({ videoGuides }: { videoGuides?: ReactNode } = {}) {
  const { t } = useTranslation(), tx = (key: string) => t("publicExperience." + key);
  return <div className="public-experience"><PublicHeader landing companySearch={<PublicNipLookup />} /><main>
    <section className="public-hero">
      <div className="public-hero-copy"><span className="public-kicker public-hero-brand">Timeax</span><h1>{tx("landingTitle")}</h1>
        <p className="public-hero-lead">{tx("landingLead")}</p>
        <div className="public-hero-actions"><Link className="button button--primary" to="/register">{tx("create")} <ArrowRight size={18} /></Link><Link className="button button--outline" to="/login">{t("common.login")}</Link><Link className="button button--outline public-leader-login" to="/leader/access">{t("factoryEnrollment.leaderLogin")}</Link></div>
      </div>
      <WorkspacePreview id="features" />
    </section>
    {videoGuides && <section className="public-section public-videos" id="video-guides" aria-labelledby="timeax-videos-title">
      <h2 id="timeax-videos-title">{tx("videosTitle")}</h2>
      {videoGuides}
    </section>}
  </main><PublicFooter /></div>;
}
