import { animate, AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { APP_VERSION, SHOWCASE_SCREENS, SitePalette } from "../data/siteData";

function CountUp({ to }: { to: number }) {
  const prefersReduced = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (prefersReduced) {
      if (ref.current) ref.current.textContent = to.toLocaleString();
      return;
    }
    const controls = animate(0, to, {
      duration: 0.85,
      ease: [0.32, 0.72, 0, 1],
      onUpdate: (v) => {
        if (ref.current) {
          ref.current.textContent = Math.round(v).toLocaleString();
        }
      },
    });
    return () => controls.stop();
  }, [prefersReduced, to]);

  return <span ref={ref}>{prefersReduced ? to.toLocaleString() : "0"}</span>;
}

interface AppShowcaseProps {
  palette?: SitePalette;
  onPaletteChange?: (p: SitePalette) => void;
}

export function AppShowcase(_props: AppShowcaseProps) {
  const [screenId, setScreenId] = useState<
    "typo" | "macros" | "overview" | "pill" | "rules"
  >("typo");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activeScreen =
    SHOWCASE_SCREENS.find((s) => s.id === screenId) ?? SHOWCASE_SCREENS[0];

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
              Inspect every setting inside the native app window
            </h2>
          </div>
          <p className="section-sub">
            Built in Tauri 2 so the settings window launches immediately and
            reads from your local SQLite database.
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
            <span className="mono">Pause shortcut: Ctrl+Alt+A</span>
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
                <strong style={{ color: "var(--accent)" }}>Local storage</strong> ·
                SQLite on disk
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
                >
              {screenId === "typo" && (
                <div style={{ display: "grid", gap: 10 }}>
                  <div className="app-setting-row">
                    <div>
                      <strong>SymSpell autocorrect (en_US)</strong>
                      <div style={{ fontSize: 13.5, color: "var(--muted)" }}>
                        Local spelling fixes across active desktop windows.
                      </div>
                    </div>
                    <span className="mini-toggle" aria-hidden="true" />
                  </div>
                  <div className="app-setting-row">
                    <div>
                      <strong>Aggressiveness level</strong>
                      <div style={{ fontSize: 13.5, color: "var(--muted)" }}>
                        Balanced checks edit distance 2 on words of 4+ characters.
                      </div>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      <span className="kbd-chip">Conservative</span>
                      <span
                        className="kbd-chip"
                        style={{
                          borderColor: "var(--accent)",
                          color: "var(--accent)",
                          fontWeight: 600,
                        }}
                      >
                        Balanced
                      </span>
                      <span className="kbd-chip">Bold</span>
                    </div>
                  </div>
                  <div className="app-setting-row">
                    <div>
                      <strong>Smart casing and punctuation</strong>
                      <div style={{ fontSize: 13.5, color: "var(--muted)" }}>
                        Fixes &ldquo;i&rdquo; &rarr; &ldquo;I&rdquo;, THis &rarr; This,
                        hELLO &rarr; Hello, double-space &rarr; period.
                      </div>
                    </div>
                    <span className="mini-toggle" aria-hidden="true" />
                  </div>
                </div>
              )}

              {screenId === "macros" && (
                <div className="app-macros-split">
                  <div style={{ display: "grid", gap: 8 }}>
                    <div className="app-setting-row" style={{ borderColor: "var(--accent)" }}>
                      <span className="mono" style={{ color: "var(--accent)", fontWeight: 600 }}>
                        winver
                      </span>
                      <span className="kbd-chip">Support</span>
                    </div>
                    <div className="app-setting-row">
                      <span className="mono">omw</span>
                      <span className="kbd-chip">Chat</span>
                    </div>
                    <div className="app-setting-row">
                      <span className="mono">sig</span>
                      <span className="kbd-chip">Email</span>
                    </div>
                  </div>
                  <div className="code-block">
                    <div style={{ color: "var(--accent)", marginBottom: 6 }}>
                      You type: winver + Space
                    </div>
                    <div>
                      You get: Press Win + R, type winver, press Enter, and send
                      a screenshot.
                    </div>
                  </div>
                </div>
              )}

              {screenId === "overview" && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                    gap: 12,
                  }}
                >
                  <div className="case-cell">
                    <div className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>
                      AUTOCORRECTS
                    </div>
                    <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }} className="tnum">
                      <CountUp to={1428} />
                    </div>
                  </div>
                  <div className="case-cell">
                    <div className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>
                      MACROS EXPANDED
                    </div>
                    <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }} className="tnum">
                      <CountUp to={612} />
                    </div>
                  </div>
                  <div className="case-cell">
                    <div className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>
                      KEYSTROKES SAVED
                    </div>
                    <div
                      className="tnum"
                      style={{
                        fontSize: 24,
                        fontWeight: 700,
                        marginTop: 6,
                        color: "var(--accent)",
                      }}
                    >
                      <CountUp to={48910} />
                    </div>
                  </div>
                </div>
              )}

              {screenId === "pill" && (
                <div
                  className="app-setting-row"
                  style={{ flexDirection: "column", alignItems: "flex-start" }}
                >
                  <div style={{ fontSize: 14, color: "var(--muted)" }}>
                    Caret placement:{" "}
                    <strong style={{ color: "var(--text)" }}>Above</strong> · Offset{" "}
                    <strong style={{ color: "var(--text)" }}>20px</strong> · Fade{" "}
                    <strong style={{ color: "var(--text)" }}>150 ms</strong>
                  </div>
                  <div className="mini-pill">
                    <span className="mini-pill-chip top">
                      <span>definitely</span>
                      <span className="kbd-chip">Tab</span>
                    </span>
                    <span className="mini-pill-chip">
                      <span>default</span>
                      <span className="kbd-chip">Alt+2</span>
                    </span>
                    <span className="mini-pill-chip">
                      <span>define</span>
                      <span className="kbd-chip">Alt+3</span>
                    </span>
                  </div>
                </div>
              )}

              {screenId === "rules" && (
                <div style={{ display: "grid", gap: 8 }}>
                  <div className="app-setting-row">
                    <span className="mono">discord.exe · slack.exe · whatsapp.exe</span>
                    <span
                      className="kbd-chip"
                      style={{ color: "var(--accent)", borderColor: "var(--accent)" }}
                    >
                      Active
                    </span>
                  </div>
                  <div className="app-setting-row">
                    <span className="mono">code.exe · cursor.exe · zed.exe</span>
                    <span className="kbd-chip">Suggest only</span>
                  </div>
                  <div className="app-setting-row">
                    <span className="mono">cmd.exe · powershell.exe · valorant.exe</span>
                    <span className="kbd-chip">Off</span>
                  </div>
                </div>
              )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
