import { MotionConfig } from "motion/react";
import { useEffect, useState } from "react";
import { AppShowcase } from "./components/AppShowcase";
import { ComparisonSection } from "./components/ComparisonSection";
import { FaqSection } from "./components/FaqSection";
import { FooterCta } from "./components/FooterCta";
import { Hero } from "./components/Hero";
import { HowItWorksStrip } from "./components/HowItWorksStrip";
import { LivePlayground } from "./components/LivePlayground";
import { Navbar } from "./components/Navbar";
import { PortalSection } from "./components/PortalSection";
import { PricingSection } from "./components/PricingSection";
import { SeasonalAtmosphere } from "./components/SeasonalAtmosphere";
import { TimeSavedCalculator } from "./components/TimeSavedCalculator";
import { WalkthroughStage } from "./components/WalkthroughStage";
import { WorkflowGrid } from "./components/WorkflowGrid";
import { PALETTES, SitePalette } from "./data/siteData";
import {
  resolveInitialSeason,
  saveSeasonPreference,
  SeasonMode,
} from "./data/seasonalTheme";

export function App() {
  const [palette, setPalette] = useState<SitePalette>("emerald");
  const [season, setSeason] = useState<SeasonMode>(() => resolveInitialSeason());
  const [modalAction, setModalAction] = useState<"download" | "pro" | null>(null);
  const [installedVersion] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("current");
  });

  useEffect(() => {
    const spec = PALETTES[palette];
    const root = document.documentElement;
    root.style.setProperty("--accent", spec.accent);
    root.style.setProperty("--accent-soft", spec.accentSoft);
    root.style.setProperty("--accent-glow", spec.accentGlow);
  }, [palette]);

  useEffect(() => {
    document.documentElement.dataset.season = season;
    saveSeasonPreference(season);
  }, [season]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="site-shell">
        <SeasonalAtmosphere active={season === "christmas"} />
        <Navbar
          palette={palette}
          onPaletteChange={setPalette}
          season={season}
          onToggleSeason={() =>
            setSeason((prev) => (prev === "christmas" ? "none" : "christmas"))
          }
          onOpenDownload={() => setModalAction("download")}
        />
        {installedVersion && (
          <div
            style={{
              background: "var(--accent-soft)",
              borderBottom: "1px solid var(--accent)",
              padding: "10px 20px",
              textAlign: "center",
              fontSize: 13,
              fontFamily: "var(--font-mono)",
            }}
          >
            Update check from Replacer v{installedVersion}: latest release is{" "}
            <strong style={{ color: "var(--accent)" }}>v0.1.5</strong> — your local SQLite
            macros &amp; RPL1 Pro license stay intact across upgrades.
          </div>
        )}
        <main>
          <Hero
            season={season}
            onOpenDownload={() => setModalAction("download")}
            onSelectPro={() => setModalAction("pro")}
          />
          <HowItWorksStrip />
          <WalkthroughStage />
          <AppShowcase palette={palette} onPaletteChange={setPalette} />
          <LivePlayground palette={palette} onPaletteChange={setPalette} />
          <WorkflowGrid />
          <ComparisonSection />
          <section className="section" style={{ paddingTop: 0, paddingBottom: 16 }}>
            <div className="container">
              <TimeSavedCalculator />
            </div>
          </section>
          <PricingSection
            externalAction={modalAction}
            onClearExternalAction={() => setModalAction(null)}
          />
          <PortalSection />
          <FaqSection />
        </main>
        <FooterCta
          onOpenDownload={() => setModalAction("download")}
          onSelectPro={() => setModalAction("pro")}
        />
      </div>
    </MotionConfig>
  );
}

export default App;
