import { AnimatePresence, motion } from "motion/react";
import { useRef, useState } from "react";
import { ClientOs, getOsCopy } from "../data/platform";
import { APP_VERSION, SHOWCASE_SCREENS, SitePalette } from "../data/siteData";

interface AppShowcaseProps {
  os?: ClientOs;
  palette?: SitePalette;
  onPaletteChange?: (p: SitePalette) => void;
}

const SCREEN_MEDIA: Record<
  "typo" | "macros" | "overview" | "pill" | "rules",
  { light: string; dark: string; w: number; h: number; alt: string }
> = {
  typo: {
    light: "/media/app-typo-light.webp",
    dark: "/media/app-typo-dark.webp",
    w: 1157,
    h: 772,
    alt: "Replacer Typo and casing settings showing SymSpell autocorrect, 9 dictionary languages, Balanced aggressiveness, and capitalization rules",
  },
  macros: {
    light: "/media/app-macros-light.webp",
    dark: "/media/app-macros-dark.webp",
    w: 1154,
    h: 770,
    alt: "Replacer Text macros editor with trigger search, Chat/Email/Support filters, dynamic variable chips, and live You type / You get preview",
  },
  overview: {
    light: "/media/app-overview-light.webp",
    dark: "/media/app-overview-dark.webp",
    w: 1180,
    h: 775,
    alt: "Replacer Overview screen showing local SQLite fix counters, 14-day activity bars, and offline engine status",
  },
  pill: {
    light: "/media/app-pill-light.webp",
    dark: "/media/app-pill-dark.webp",
    w: 1151,
    h: 772,
    alt: "Replacer Caret pill settings with live preview, Above/Below placement, opacity, vertical offset, and auto-hide timer",
  },
  rules: {
    light: "/media/app-rules-light.webp",
    dark: "/media/app-rules-dark.webp",
    w: 1155,
    h: 769,
    alt: "Replacer App rules list configuring On, Suggest only, and Off behavior for apps like code.exe, cursor.exe, chatgpt.exe, and cs2.exe",
  },
};

export function AppShowcase({ os = "windows" }: AppShowcaseProps) {
  const osCopy = getOsCopy(os);
  const [screenId, setScreenId] = useState<
    "typo" | "macros" | "overview" | "pill" | "rules"
  >("typo");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activeScreen =
    SHOWCASE_SCREENS.find((s) => s.id === screenId) ?? SHOWCASE_SCREENS[0];
  const media = SCREEN_MEDIA[activeScreen.id];

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    let nextIdx: number | null = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      nextIdx = (idx + 1) % SHOWCASE_SCREENS.length;
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      nextIdx = (idx - 1 + SHOWCASE_SCREENS.length) % SHOWCASE_SCREENS.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = SHOWCASE_SCREENS.length - 1;
    }

    if (nextIdx !== null) {
      e.preventDefault();
      setScreenId(SHOWCASE_SCREENS[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  }

  return (
    <section id="showcase" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">Desktop interface</div>
            <h2 className="section-title">
              Real screenshots from the Windows and macOS app
            </h2>
          </div>
          <p className="section-sub">
            Built in Rust and Tauri 2 so every setting opens quickly and reads
            from your local SQLite vault. Switches automatically with your light
            or dark appearance setting.
          </p>
        </div>

        <div className="app-frame">
          <div className="app-titlebar">
            <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <img
                src="/replacer-icon.png"
                alt="Replacer app icon"
                width={18}
                height={18}
                loading="lazy"
                style={{ borderRadius: 4 }}
              />
              <span>Replacer · v{APP_VERSION}</span>
            </div>
            <span className="mono">Pause shortcut: {osCopy.pauseShortcut}</span>
          </div>

          <div className="app-body-grid">
            <aside
              className="app-sidebar"
              role="tablist"
              aria-label="Desktop interface screens"
            >
              {SHOWCASE_SCREENS.map((s, idx) => {
                const selected = screenId === s.id;
                return (
                  <button
                    key={s.id}
                    ref={(el) => {
                      tabRefs.current[idx] = el;
                    }}
                    id={`showcase-tab-${s.id}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-controls={`showcase-panel-${s.id}`}
                    tabIndex={selected ? 0 : -1}
                    className="app-nav-item"
                    onClick={() => setScreenId(s.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  >
                    {selected && (
                      <motion.span
                        layoutId="showcase-active-bar"
                        className="motion-tab-accent"
                        aria-hidden="true"
                        transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      />
                    )}
                    <span>{s.label}</span>
                    <span className="kbd-chip">{s.badge}</span>
                  </button>
                );
              })}

              <div
                style={{
                  marginTop: "auto",
                  padding: "10px 8px 2px",
                  borderTop: "1px dashed var(--line)",
                  fontSize: 12.5,
                  color: "var(--muted)",
                }}
              >
                <strong style={{ color: "var(--accent)" }}>100% Offline</strong> ·
                Local SQLite database
              </div>
            </aside>

            <div
              id={`showcase-panel-${activeScreen.id}`}
              role="tabpanel"
              aria-labelledby={`showcase-tab-${activeScreen.id}`}
              className="app-screen-pane"
            >
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <div>
                  <h3 style={{ margin: 0, fontSize: 19, color: "var(--text)" }}>
                    {activeScreen.title}
                  </h3>
                  <p style={{ margin: "4px 0 0", fontSize: 14, color: "var(--muted)" }}>
                    {activeScreen.subtitle}
                  </p>
                </div>
                <span className="badge-tag">{activeScreen.badge}</span>
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={screenId}
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.32, 0.72, 0, 1] }}
                  className="real-shot-frame"
                >
                  <img
                    src={media.light}
                    alt={media.alt}
                    width={media.w}
                    height={media.h}
                    loading="lazy"
                    decoding="async"
                    className="real-shot-img theme-img-light"
                  />
                  <img
                    src={media.dark}
                    alt={media.alt}
                    width={media.w}
                    height={media.h}
                    loading="lazy"
                    decoding="async"
                    className="real-shot-img theme-img-dark"
                  />
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
