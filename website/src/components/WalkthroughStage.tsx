import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { WALKTHROUGH_STAGES } from "../data/siteData";

export function WalkthroughStage() {
  const [activeId, setActiveId] = useState<
    "autocorrect" | "expand" | "protect" | "suggest"
  >("autocorrect");
  const activeStage =
    WALKTHROUGH_STAGES.find((s) => s.id === activeId) ?? WALKTHROUGH_STAGES[0];

  return (
    <section id="walkthrough" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">How it works</div>
            <h2 className="section-title">Fast spelling fixes and snippets in every app</h2>
          </div>
          <p className="section-sub">
            Switch tabs to see how Replacer cleans up typos, expands replies, and keeps private
            fields untouched.
          </p>
        </div>

        <div className="walk-grid">
          <div className="walk-steps" role="tablist" aria-label="Workflow stages">
            {WALKTHROUGH_STAGES.map((stage) => {
              const selected = stage.id === activeId;
              return (
                <button
                  key={stage.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className="walk-step-btn"
                  onClick={() => setActiveId(stage.id)}
                >
                  {selected && (
                    <motion.span
                      layoutId="walk-step-pill"
                      className="walk-step-pill"
                      transition={{ type: "spring", stiffness: 400, damping: 32 }}
                    />
                  )}
                  <div className="walk-step-inner">
                    <div className="walk-step-row">
                      <span className="walk-step-title">{stage.title}</span>
                    </div>
                    <div className="walk-step-eyebrow">{stage.eyebrow}</div>
                    {selected && <p className="walk-step-copy">{stage.summary}</p>}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="surface-card walk-stage">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeStage.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
              >
                {activeStage.id === "autocorrect" && (
                  <div className="stage-demo-card">
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                        flexWrap: "wrap",
                      }}
                    >
                      <span className="vf-badge">Autocorrect &amp; casing</span>
                      <span className="mono" style={{ fontSize: 11.5, color: "var(--muted)" }}>
                        Conservative · Balanced · Bold
                      </span>
                    </div>
                    <div className="vf-demo-lines">
                      <div className="vf-line">
                        <span>definately + Space</span>
                        <span style={{ color: "var(--accent)" }}>definitely</span>
                      </div>
                      <div className="vf-line">
                        <span>hELLO / THis / i</span>
                        <span style={{ color: "var(--text)" }}>Hello / This / I</span>
                      </div>
                      <div className="vf-line">
                        <span>hello , world . + 2x Space</span>
                        <span style={{ color: "var(--text)" }}>hello, world.</span>
                      </div>
                    </div>
                  </div>
                )}

                {activeStage.id === "expand" && (
                  <div className="stage-demo-card">
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                        flexWrap: "wrap",
                      }}
                    >
                      <span className="vf-badge">Text snippets</span>
                      <span className="mono" style={{ fontSize: 11.5, color: "var(--muted)" }}>
                        Space, Tab, or Instant
                      </span>
                    </div>
                    <div className="vf-demo-lines">
                      <div className="vf-line">
                        <span>sig + Space</span>
                        <span style={{ color: "var(--accent)" }}>Best, nips · 2026-12-14</span>
                      </div>
                      <div className="vf-line">
                        <span>&#123;&#123;date+3d&#125;&#125;</span>
                        <span style={{ color: "var(--text)" }}>Auto-offsets days, weeks, months</span>
                      </div>
                      <div className="vf-line">
                        <span>&#123;&#123;order_id&#125;&#125;</span>
                        <span style={{ color: "var(--text)" }}>
                          Prompts for value + places &#123;&#123;cursor&#125;&#125;
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {activeStage.id === "protect" && (
                  <div className="stack-layers">
                    <div className="stack-layer">
                      <div>
                        <div style={{ fontSize: 12, color: "var(--accent)", marginBottom: 2 }}>
                          Zero typing lag
                        </div>
                        <strong>Runs quietly in the background across Windows &amp; macOS</strong>
                      </div>
                      <span className="kbd-chip">&lt; 0.01 ms</span>
                    </div>
                    <div className="stack-layer">
                      <div>
                        <div style={{ fontSize: 12, color: "var(--accent)", marginBottom: 2 }}>
                          Password boxes skipped automatically
                        </div>
                        <strong>Detects login fields and pauses before any correction runs</strong>
                      </div>
                      <span className="kbd-chip">AltGr safe</span>
                    </div>
                    <div className="stack-layer">
                      <div>
                        <div style={{ fontSize: 12, color: "var(--accent)", marginBottom: 2 }}>
                          Saved only on your computer
                        </div>
                        <strong>No internet access inside the app · manage backups online</strong>
                      </div>
                      <span className="kbd-chip">100% Offline</span>
                    </div>
                  </div>
                )}

                {activeStage.id === "suggest" && (
                  <div style={{ display: "grid", gap: 14 }}>
                    <div
                      className="mini-pill"
                      style={{ justifyContent: "space-between", width: "100%" }}
                    >
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <span className="mini-pill-chip top">
                          <span>tomorrow</span>
                          <span className="kbd-chip">Tab</span>
                        </span>
                        <span className="mini-pill-chip">
                          <span>today</span>
                          <span className="kbd-chip">Alt+2</span>
                        </span>
                        <span className="mini-pill-chip">
                          <span>tonight</span>
                          <span className="kbd-chip">Alt+3</span>
                        </span>
                      </div>
                      <span style={{ fontSize: 12, color: "var(--accent)", paddingRight: 4 }}>
                        Learns accepted words
                      </span>
                    </div>

                    <div className="case-matrix">
                      <div className="case-cell">
                        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>Lowercase</div>
                        <div className="mono" style={{ marginTop: 6, color: "var(--accent)", fontSize: 12.5 }}>
                          omw -&gt; on my way
                        </div>
                      </div>
                      <div className="case-cell">
                        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>Title case</div>
                        <div className="mono" style={{ marginTop: 6, color: "var(--accent)", fontSize: 12.5 }}>
                          Omw -&gt; On my way
                        </div>
                      </div>
                      <div className="case-cell">
                        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>All caps</div>
                        <div className="mono" style={{ marginTop: 6, color: "var(--accent)", fontSize: 12.5 }}>
                          OMW -&gt; ON MY WAY
                        </div>
                      </div>
                    </div>

                    <div className="vf-line">
                      <span>Revert a fix twice with Backspace</span>
                      <span style={{ color: "var(--accent)" }}>Protected in Word Guard</span>
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            <div className="hud-footer">
              <span>{activeStage.footerLeft}</span>
              <span>{activeStage.footerRight}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
