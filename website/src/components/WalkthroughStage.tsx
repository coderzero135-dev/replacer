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
            <div className="eyebrow">01 — CORE WORKFLOW</div>
            <h2 className="section-title">AUTOCORRECT + MACROS. ZERO LAG.</h2>
          </div>
          <p className="section-sub">
            Switch stages to see how Replacer catches typos with SymSpell, expands dynamic macros,
            and shields private inputs offline.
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
                  <div className="walk-step-row">
                    <span className="walk-step-title">{stage.title}</span>
                    <span className="walk-step-code">{stage.code}</span>
                  </div>
                  <div className="walk-step-eyebrow">{stage.eyebrow}</div>
                  {selected && <p className="walk-step-copy">{stage.summary}</p>}
                </button>
              );
            })}
          </div>

          <div className="eng-box is-active walk-stage">
            <span className="corner-tick tl" />
            <span className="corner-tick tr" />
            <span className="corner-tick bl" />
            <span className="corner-tick br" />

            <AnimatePresence mode="wait">
              <motion.div
                key={activeStage.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
              >
                {activeStage.id === "autocorrect" && (
                  <div className="viewfinder-card">
                    <span className="vf-bracket tl" />
                    <span className="vf-bracket tr" />
                    <span className="vf-bracket bl" />
                    <span className="vf-bracket br" />
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                      }}
                    >
                      <span className="vf-badge">SYMSPELL AUTOCORRECT</span>
                      <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                        CONSERVATIVE · BALANCED · BOLD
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
                        <span style={{ color: "var(--text)" }}>hello, world. (clean spacing)</span>
                      </div>
                    </div>
                  </div>
                )}

                {activeStage.id === "expand" && (
                  <div className="viewfinder-card">
                    <span className="vf-bracket tl" />
                    <span className="vf-bracket tr" />
                    <span className="vf-bracket bl" />
                    <span className="vf-bracket br" />
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                      }}
                    >
                      <span className="vf-badge">REPLACED IN &lt; 1MS</span>
                      <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                        SENDINPUT UNICODE / PASTE &gt; 200 CHARS
                      </span>
                    </div>
                    <div className="vf-demo-lines">
                      <div className="vf-line">
                        <span>trigger: sig + Space</span>
                        <span style={{ color: "var(--accent)" }}>Best, nips · 2026-12-13</span>
                      </div>
                      <div className="vf-line">
                        <span>math: &#123;&#123;date+3d&#125;&#125;</span>
                        <span style={{ color: "var(--text)" }}>Auto-offsets d / w / m / y</span>
                      </div>
                      <div className="vf-line">
                        <span>prompt: &#123;&#123;order_id&#125;&#125;</span>
                        <span style={{ color: "var(--text)" }}>
                          Custom modal + &#123;&#123;cursor&#125;&#125;
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {activeStage.id === "protect" && (
                  <div className="exploded-stack">
                    <div className="stack-layer">
                      <div>
                        <div className="stack-layer-code">01 // HOOK THREAD</div>
                        <strong>WH_KEYBOARD_LL / CGEventTap</strong>
                      </div>
                      <span className="kbd-chip">0 LOCKS · CHANNEL</span>
                    </div>
                    <div className="stack-layer">
                      <div>
                        <div className="stack-layer-code">02 // ENGINE WORKER</div>
                        <strong>SymSpell + Word Guard + Casing Rules</strong>
                      </div>
                      <span className="kbd-chip">2.52 µs MEAN</span>
                    </div>
                    <div className="stack-layer">
                      <div>
                        <div className="stack-layer-code">03 // HARDWARE SHIELD</div>
                        <strong>UIA Password Check + IsSecureEventInput</strong>
                      </div>
                      <span className="kbd-chip">ALTGR SAFE</span>
                    </div>
                    <div className="stack-layer" style={{ borderColor: "var(--accent)" }}>
                      <div>
                        <div className="stack-layer-code">04 // AIR-GAP LOCK</div>
                        <strong>Strict Self CSP + Zero HTTP Crates</strong>
                      </div>
                      <span className="kbd-chip">0 TELEMETRY</span>
                    </div>
                  </div>
                )}

                {activeStage.id === "suggest" && (
                  <div className="suggest-wall">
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
                      <span className="mono" style={{ fontSize: 11, color: "var(--accent)" }}>
                        LOCAL N-GRAM
                      </span>
                    </div>

                    <div className="case-matrix">
                      <div className="case-cell">
                        <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                          LOWERCASE
                        </div>
                        <div className="mono" style={{ marginTop: 8, color: "var(--accent)" }}>
                          omw -&gt; on my way
                        </div>
                      </div>
                      <div className="case-cell">
                        <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                          TITLE CASE
                        </div>
                        <div className="mono" style={{ marginTop: 8, color: "var(--accent)" }}>
                          Omw -&gt; On my way
                        </div>
                      </div>
                      <div className="case-cell">
                        <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                          ALL CAPS
                        </div>
                        <div className="mono" style={{ marginTop: 8, color: "var(--accent)" }}>
                          OMW -&gt; ON MY WAY
                        </div>
                      </div>
                    </div>

                    <div className="vf-line">
                      <span>2x Backspace revert on unknown slang</span>
                      <span style={{ color: "var(--accent)" }}>Auto-added to Word Guard</span>
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            <div className="hud-footer">
              <span>{activeStage.hudLeft}</span>
              <span>{activeStage.hudRight}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
