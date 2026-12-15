import { animate, AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { PALETTES, SHOWCASE_SCREENS, SitePalette } from "../data/siteData";

function CountUp({ to }: { to: number }) {
  const prefersReduced = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (prefersReduced) {
      if (ref.current) ref.current.textContent = to.toLocaleString();
      return;
    }
    const controls = animate(0, to, {
      duration: 0.9,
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
  palette: SitePalette;
  onPaletteChange: (p: SitePalette) => void;
}

export function AppShowcase({ palette, onPaletteChange }: AppShowcaseProps) {
  const [screenId, setScreenId] = useState<
    "typo" | "macros" | "overview" | "pill" | "rules"
  >("typo");
  const [surfaceMode, setSurfaceMode] = useState<"dark" | "light">("dark");

  const activeScreen =
    SHOWCASE_SCREENS.find((s) => s.id === screenId) ?? SHOWCASE_SCREENS[0];

  return (
    <section id="showcase" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">Desktop interface</div>
            <h2 className="section-title">Designed to feel native on Windows and macOS</h2>
          </div>
          <div className="pg-presets" role="group" aria-label="Preview theme inside app">
            {(Object.keys(PALETTES) as SitePalette[]).map((id) => (
              <button
                key={id}
                type="button"
                className="pg-chip-btn"
                aria-pressed={palette === id}
                onClick={() => onPaletteChange(id)}
              >
                {PALETTES[id].label} UI
              </button>
            ))}
            <button
              type="button"
              className="pg-chip-btn"
              aria-pressed={surfaceMode === "light"}
              onClick={() => setSurfaceMode((m) => (m === "dark" ? "light" : "dark"))}
            >
              {surfaceMode === "dark" ? "Light mode" : "Dark mode"}
            </button>
          </div>
        </div>

        <div className={`app-frame${surfaceMode === "light" ? " is-light-preview" : ""}`}>
          <div className="app-titlebar">
            <span>Replacer · v0.1.7</span>
            <span>Pause shortcut: Ctrl+Alt+A</span>
          </div>

          <div className="app-body-grid">
            <aside className="app-glass-sidebar" role="tablist" aria-label="App screens">
              {SHOWCASE_SCREENS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={screenId === s.id}
                  className="app-nav-item"
                  onClick={() => setScreenId(s.id)}
                >
                  {screenId === s.id && (
                    <motion.span
                      layoutId="showcase-nav-pill"
                      className="showcase-nav-pill"
                      transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    />
                  )}
                  <span>{s.label}</span>
                  <span className="kbd-chip" style={{ fontSize: 9.5 }}>
                    {s.badge}
                  </span>
                </button>
              ))}
              <div
                style={{
                  marginTop: "auto",
                  padding: "10px 10px 2px",
                  borderTop: "1px dashed rgba(255,255,255,0.08)",
                  fontSize: 11.5,
                  color: "var(--muted)",
                }}
              >
                <strong style={{ color: "var(--accent)" }}>Offline</strong> · Local SQLite database
              </div>
            </aside>

            <div className="app-screen-pane">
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
                  <h3 style={{ margin: 0, fontSize: 19 }}>{activeScreen.title}</h3>
                  <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--muted)" }}>
                    {activeScreen.subtitle}
                  </p>
                </div>
                <span className="vf-badge">{activeScreen.badge}</span>
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={screenId}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
                  style={{ display: "grid", gap: 10 }}
                >
                  {screenId === "typo" && (
                    <>
                      <div className="app-setting-row">
                        <div>
                          <strong>SymSpell Autocorrect (en_US)</strong>
                          <div style={{ fontSize: 12, color: "var(--muted)" }}>
                            Instant offline typo repair across every active window.
                          </div>
                        </div>
                        <span className="mini-toggle" />
                      </div>
                      <div className="app-setting-row">
                        <div>
                          <strong>Aggressiveness level</strong>
                          <div style={{ fontSize: 12, color: "var(--muted)" }}>
                            Balanced = edit distance 2 on words 4+ chars.
                          </div>
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          <span className="kbd-chip">Conservative</span>
                          <span
                            className="kbd-chip"
                            style={{ borderColor: "var(--accent)", color: "var(--accent)" }}
                          >
                            Balanced
                          </span>
                          <span className="kbd-chip">Bold</span>
                        </div>
                      </div>
                      <div className="app-setting-row">
                        <div>
                          <strong>Smart casing &amp; punctuation</strong>
                          <div style={{ fontSize: 12, color: "var(--muted)" }}>
                            Fixes &quot;i&quot; -&gt; &quot;I&quot;, THis -&gt; This, hELLO -&gt;
                            Hello, double-space -&gt; period.
                          </div>
                        </div>
                        <span className="mini-toggle" />
                      </div>
                    </>
                  )}

                  {screenId === "macros" && (
                    <div className="app-macros-split">
                      <div style={{ display: "grid", gap: 6 }}>
                        <div className="app-setting-row" style={{ borderColor: "var(--accent)" }}>
                          <span className="mono" style={{ color: "var(--accent)" }}>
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
                      <div className="hero-card-code" style={{ marginTop: 0 }}>
                        <div style={{ color: "var(--accent)", marginBottom: 6 }}>
                          You type: winver + Space
                        </div>
                        <div>
                          You get: Press Win + R, type winver, hit Enter, and send a screenshot.
                        </div>
                      </div>
                    </div>
                  )}

                  {screenId === "overview" && (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                        gap: 10,
                      }}
                    >
                      <div className="case-cell">
                        <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                          AUTOCORRECTS
                        </div>
                        <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }} className="tnum">
                          <CountUp to={1428} />
                        </div>
                      </div>
                      <div className="case-cell">
                        <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                          MACROS EXPANDED
                        </div>
                        <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }} className="tnum">
                          <CountUp to={612} />
                        </div>
                      </div>
                      <div className="case-cell">
                        <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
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
                    <div className="app-setting-row" style={{ flexDirection: "column", alignItems: "flex-start" }}>
                      <div style={{ fontSize: 13, color: "var(--muted)" }}>
                        Caret placement: <strong style={{ color: "#fff" }}>Above</strong> · Offset{" "}
                        <strong style={{ color: "#fff" }}>20px</strong> · Fade{" "}
                        <strong style={{ color: "#fff" }}>150 ms</strong>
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
                        <span className="kbd-chip" style={{ color: "var(--accent)", borderColor: "var(--accent)" }}>
                          ON (Autocorrect + Macros)
                        </span>
                      </div>
                      <div className="app-setting-row">
                        <span className="mono">code.exe · cursor.exe · zed.exe</span>
                        <span className="kbd-chip">SUGGEST ONLY</span>
                      </div>
                      <div className="app-setting-row">
                        <span className="mono">cmd.exe · powershell.exe · valorant.exe</span>
                        <span className="kbd-chip">OFF</span>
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
