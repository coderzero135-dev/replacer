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
import { PricingSection } from "./components/PricingSection";
import { SeasonalAtmosphere } from "./components/SeasonalAtmosphere";
import { WorkflowGrid } from "./components/WorkflowGrid";
import { APP_VERSION, SitePalette } from "./data/siteData";
import {
  resolveInitialSeason,
  resolveInitialTheme,
  saveSeasonPreference,
  saveThemePreference,
  SeasonMode,
  ThemePreference,
} from "./data/seasonalTheme";

export function App() {
  const [palette, setPalette] = useState<SitePalette>("emerald");
  const [theme, setTheme] = useState<ThemePreference>(() => resolveInitialTheme());
  const [season, setSeason] = useState<SeasonMode>(() => resolveInitialSeason());
  const [modalAction, setModalAction] = useState<"download" | "pro" | null>(null);
  const [installedVersion] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("current");
  });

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

  return (
    <MotionConfig reducedMotion="user">
      <div className="site-shell">
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <SeasonalAtmosphere active={season === "christmas"} />
        <Navbar onOpenDownload={() => setModalAction("download")} />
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
          <Hero
            onOpenDownload={() => setModalAction("download")}
            onSelectPro={() => setModalAction("pro")}
          />
          <HowItWorksStrip />
          <AppShowcase palette={palette} onPaletteChange={setPalette} />
          <LivePlayground palette={palette} onPaletteChange={setPalette} />
          <WorkflowGrid />
          <PricingSection
            externalAction={modalAction}
            onClearExternalAction={() => setModalAction(null)}
          />
          <PortalSection />
          <FaqSection />
        </main>
        <FooterCta
          theme={theme}
          onThemeChange={setTheme}
          season={season}
          onToggleSeason={() =>
            setSeason((prev) => (prev === "christmas" ? "none" : "christmas"))
          }
          onOpenDownload={() => setModalAction("download")}
          onSelectPro={() => setModalAction("pro")}
        />
      </div>
    </MotionConfig>
  );
}

export default App;
