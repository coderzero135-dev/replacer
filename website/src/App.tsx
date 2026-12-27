import { MotionConfig } from "motion/react";
import { useEffect, useState } from "react";
import { AppShowcase } from "./components/AppShowcase";
import { FaqSection } from "./components/FaqSection";
import { FooterCta } from "./components/FooterCta";
import { Hero } from "./components/Hero";
import { HowItWorksStrip } from "./components/HowItWorksStrip";
import { LivePlayground } from "./components/LivePlayground";
import { Navbar } from "./components/Navbar";
import { PortalSection } from "./components/PortalSection";
import { PrivacyPage } from "./components/PrivacyPage";
import { SiteConsent, getAnalyticsConsent } from "./components/SiteConsent";
import { TermsPage } from "./components/TermsPage";
import { SpeedInsights } from "@vercel/speed-insights/react";
import { PricingSection } from "./components/PricingSection";
import { SeasonalAtmosphere } from "./components/SeasonalAtmosphere";
import { WorkflowGrid } from "./components/WorkflowGrid";
import { APP_VERSION } from "./data/siteData";
import { resolveInitialOs, saveOsPreference, ClientOs } from "./data/platform";
import {
  resolveInitialSeason,
  resolveInitialTheme,
  saveSeasonPreference,
  saveThemePreference,
  SeasonMode,
  ThemePreference,
} from "./data/seasonalTheme";

export function App() {
  const [theme, setTheme] = useState<ThemePreference>(() => resolveInitialTheme());
  const [season, setSeason] = useState<SeasonMode>(() => resolveInitialSeason());
  const [os, setOs] = useState<ClientOs>(() => resolveInitialOs());
  const [modalAction, setModalAction] = useState<"download" | "pro" | null>(null);
  const [installedVersion] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("current");
  });
  const route = typeof window === "undefined" ? "/" : window.location.pathname;
  const [analyticsConsent, setAnalyticsConsent] = useState(() => getAnalyticsConsent());

  useEffect(() => {
    if (theme === "system") {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = theme;
    }
    saveThemePreference(theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.season = season;
    saveSeasonPreference(season);
  }, [season]);

  useEffect(() => {
    document.documentElement.dataset.os = os;
    saveOsPreference(os);
  }, [os]);

  useEffect(() => {
    const syncConsent = () => setAnalyticsConsent(getAnalyticsConsent());
    window.addEventListener("site-consent-change", syncConsent);
    return () => window.removeEventListener("site-consent-change", syncConsent);
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <div className="site-shell">
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <SeasonalAtmosphere active={season === "christmas"} />
        <Navbar os={os} onOpenDownload={() => setModalAction("download")} />
        {installedVersion && (
          <div
            role="status"
            style={{
              background: "var(--accent-soft)",
              borderBottom: "1px solid var(--accent)",
              padding: "10px 20px",
              textAlign: "center",
              fontSize: 13.5,
              fontFamily: "var(--font-mono)",
            }}
          >
            Update check from Replacer v{installedVersion}: latest release is{" "}
            <strong style={{ color: "var(--accent)" }}>v{APP_VERSION}</strong> — your local SQLite
            vault and RPL1 license stay intact across upgrades.
          </div>
        )}
        <main id="main-content">
          {route === "/account" ? (
            <PortalSection os={os} />
          ) : route === "/privacy" ? (
            <PrivacyPage />
          ) : route === "/terms" ? (
            <TermsPage />
          ) : route === "/features" ? (
            <>
              <section className="section"><div className="container section-head"><div><div className="eyebrow">Explore Replacer</div><h1 className="section-title">A closer look at how it works</h1></div><p className="section-sub">See the controls, privacy details, and examples before you install.</p></div></section>
              <HowItWorksStrip os={os} />
              <WorkflowGrid os={os} />
              <AppShowcase os={os} />
              <LivePlayground os={os} />
            </>
          ) : <>
          <Hero
            os={os}
            onOpenDownload={() => setModalAction("download")}
            onSelectPro={() => setModalAction("pro")}
          />
          <HowItWorksStrip compact os={os} />
          <section className="section-cta-strip" aria-label="More product details">
            <div className="container section-cta-inner">
              <p className="section-cta-copy">
                Want to test typos, casing fixes, and text macros before installing?
              </p>
              <a className="btn-secondary btn-sm" href="/features">
                Explore features and live demo
              </a>
            </div>
          </section>
          <PricingSection
            os={os}
            onOsChange={setOs}
            externalAction={modalAction}
            onClearExternalAction={() => setModalAction(null)}
          />
          <FaqSection />
          </>}
        </main>
        <FooterCta
          compact={route !== "/features"}
          os={os}
          theme={theme}
          onThemeChange={setTheme}
          season={season}
          onToggleSeason={() =>
            setSeason((prev) => (prev === "christmas" ? "none" : "christmas"))
          }
          onOpenDownload={() => setModalAction("download")}
          onSelectPro={() => setModalAction("pro")}
        />
        <SiteConsent />
        {analyticsConsent && <SpeedInsights />}
      </div>
    </MotionConfig>
  );
}

export default App;
