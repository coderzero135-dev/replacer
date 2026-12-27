import { AnimatePresence, motion } from "motion/react";
import { useRef, useState } from "react";
import { ClientOs, getOsCopy } from "../data/platform";
import {
  FEATURE_BENEFITS,
  HOW_IT_WORKS_STEPS,
  WALKTHROUGH_STAGES,
} from "../data/siteData";
import { SpotlightCard } from "./SpotlightCard";

export function HowItWorksStrip({
  compact = false,
  os = "windows",
}: {
  compact?: boolean;
  os?: ClientOs;
}) {
  const osCopy = getOsCopy(os);
  const [activeId, setActiveId] = useState<
    "autocorrect" | "expand" | "protect" | "suggest"
  >("autocorrect");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activeStage =
    WALKTHROUGH_STAGES.find((s) => s.id === activeId) ?? WALKTHROUGH_STAGES[0];

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIdx = (idx + 1) % WALKTHROUGH_STAGES.length;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIdx = (idx - 1 + WALKTHROUGH_STAGES.length) % WALKTHROUGH_STAGES.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = WALKTHROUGH_STAGES.length - 1;
    }

    if (nextIdx !== null) {
      e.preventDefault();
      setActiveId(WALKTHROUGH_STAGES[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  }

  return (
    <section id="how-it-works" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">How it works</div>
            <h2 className="section-title">
              Setup takes ten seconds, typing stays local
            </h2>
          </div>
          <p className="section-sub">
            Replacer handles spelling fixes, capitalization repair, text
            shortcuts, and quiet suggestions across desktop apps with no server
            connection in the app itself.
          </p>
        </div>

        <div className="steps-3-grid">
          {HOW_IT_WORKS_STEPS.map((item) => (
            <SpotlightCard key={item.step} className="step-card">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span className="badge-tag tnum">Step {item.step}</span>
                <span className="kbd-chip">{item.tag}</span>
              </div>
              <h3>{item.title}</h3>
              <p>{item.step === "01" ? osCopy.stepOneBody : item.body}</p>
            </SpotlightCard>
          ))}
        </div>

        {!compact && <><div id="walkthrough" className="walk-grid">
          <div
            className="walk-steps"
            role="tablist"
            aria-label="Replacer features walkthrough"
          >
            {WALKTHROUGH_STAGES.map((stage, idx) => {
              const selected = stage.id === activeId;
              return (
                  <button
                  key={stage.id}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  id={`walk-tab-${stage.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`walk-panel-${stage.id}`}
                  tabIndex={selected ? 0 : -1}
                  className="walk-step-btn"
                  onClick={() => setActiveId(stage.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                >
                  {selected && (
                    <motion.span
                      layoutId="walkthrough-active-bar"
                      className="motion-tab-accent"
                      aria-hidden="true"
                      transition={{ duration: 0.18, ease: "easeOut" }}
                    />
                  )}
                  <div className="walk-step-title">{stage.title}</div>
                  <div className="walk-step-eyebrow">{stage.eyebrow}</div>
                  {selected && <p className="walk-step-copy">{stage.summary}</p>}
                </button>
              );
            })}
          </div>

          <div
            id={`walk-panel-${activeStage.id}`}
            role="tabpanel"
            aria-labelledby={`walk-tab-${activeStage.id}`}
            className="surface-card walk-stage"
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={activeStage.id}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
            {activeStage.id === "autocorrect" && (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <span className="badge-tag">Autocorrect and casing</span>
                  <span className="mono" style={{ fontSize: 12.5, color: "var(--muted)" }}>
                    Conservative · Balanced · Bold
                  </span>
                </div>
                <div className="vf-demo-lines">
                  <div className="vf-line">
                    <span className="mono">definately + Space</span>
                    <span className="mono" style={{ color: "var(--accent)", fontWeight: 600 }}>
                      definitely
                    </span>
                  </div>
                  <div className="vf-line">
                    <span className="mono">hELLO / THis / i</span>
                    <span className="mono">Hello / This / I</span>
                  </div>
                  <div className="vf-line">
                    <span className="mono">hello , world . + 2x Space</span>
                    <span className="mono">hello, world.</span>
                  </div>
                </div>
              </div>
            )}

            {activeStage.id === "expand" && (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <span className="badge-tag">Text snippets</span>
                  <span className="mono" style={{ fontSize: 12.5, color: "var(--muted)" }}>
                    Space, Tab, or immediate
                  </span>
                </div>
                <div className="vf-demo-lines">
                  <div className="vf-line">
                    <span className="mono">sig + Space</span>
                    <span className="mono" style={{ color: "var(--accent)", fontWeight: 600 }}>
                      Best, nips · 2026-12-15
                    </span>
                  </div>
                  <div className="vf-line">
                    <span className="mono">&#123;&#123;date+3d&#125;&#125;</span>
                    <span>Offsets days, weeks, or months automatically</span>
                  </div>
                  <div className="vf-line">
                    <span className="mono">&#123;&#123;order_id&#125;&#125;</span>
                    <span>Prompts once and sets &#123;&#123;cursor&#125;&#125;</span>
                  </div>
                </div>
              </div>
            )}

            {activeStage.id === "protect" && (
              <div className="vf-demo-lines" style={{ marginTop: 0 }}>
                <div className="vf-line">
                  <div>
                    <strong>Password fields skipped automatically</strong>
                    <div style={{ fontSize: 13.5, color: "var(--muted)" }}>
                      Detects OS password controls before processing text
                    </div>
                  </div>
                  <span className="kbd-chip">AltGr safe</span>
                </div>
                <div className="vf-line">
                  <div>
                    <strong>Per-app behavior rules</strong>
                    <div style={{ fontSize: 13.5, color: "var(--muted)" }}>
                      Set Active, Suggest only, or Off for terminals and games
                    </div>
                  </div>
                  <span className="kbd-chip">{osCopy.pauseShortcut}</span>
                </div>
                <div className="vf-line">
                  <div>
                    <strong>Local SQLite vault only</strong>
                    <div style={{ fontSize: 13.5, color: "var(--muted)" }}>
                      No background network requests; voice model download is optional
                    </div>
                  </div>
                  <span className="kbd-chip">On-device</span>
                </div>
              </div>
            )}

            {activeStage.id === "suggest" && (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <span className="badge-tag">Cursor pill</span>
                  <span className="mono" style={{ fontSize: 12.5, color: "var(--muted)" }}>
                    Non-focusing overlay
                  </span>
                </div>
                <div className="discord-pill-capture">
                  <img
                    src="/media/caret-pill-discord.webp"
                    alt="Real Replacer Caret Pill floating above Discord offering defined, definition, and define while typing def"
                    width={673}
                    height={103}
                    loading="lazy"
                    decoding="async"
                  />
                </div>
                <div className="vf-demo-lines">
                  <div className="vf-line">
                    <span>Real capture inside Discord — floats above the cursor without taking focus</span>
                    <span className="kbd-chip">Tab · {osCopy.altKey}+1..3</span>
                  </div>
                </div>
              </div>
            )}

            <div
              style={{
                paddingTop: 14,
                borderTop: "1px solid var(--line)",
                display: "flex",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 10,
                fontSize: 13.5,
                color: "var(--muted)",
              }}
            >
              <span>{activeStage.footerLeft}</span>
              <span className="mono">{activeStage.footerRight}</span>
            </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        <div className="benefits-grid">
          {FEATURE_BENEFITS.map((feat) => (
            <SpotlightCard key={feat.title} className="benefit-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="badge-tag">{feat.category}</span>
                {feat.example && (
                  <span className="mono" style={{ fontSize: 12.5, color: "var(--muted)" }}>
                    {feat.example}
                  </span>
                )}
              </div>
              <h3>{feat.title}</h3>
              <p>{feat.description}</p>
            </SpotlightCard>
          ))}
        </div>
        </>}
      </div>
    </section>
  );
}
