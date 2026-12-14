import { motion } from "motion/react";
import {
  APP_MARQUEE,
  BENTO_CASES,
  ENGINEERING_GRID,
} from "../data/siteData";

const EASE = [0.32, 0.72, 0, 1] as const;

export function WorkflowGrid() {
  const repeatedApps = [...APP_MARQUEE, ...APP_MARQUEE];

  return (
    <>
      <div className="marquee-band" aria-label="Supported desktop workflows">
        <div className="marquee-track">
          {repeatedApps.map((name, idx) => (
            <span key={`${name}-${idx}`} className="marquee-app">
              {name}
            </span>
          ))}
        </div>
      </div>

      <section className="section">
        <div className="container">
          <div className="section-head">
            <div>
              <div className="eyebrow">Everywhere you write</div>
              <h2 className="section-title">Adapts cleanly to each app</h2>
            </div>
            <p className="section-sub">
              Full autocorrect and snippets in chat, quiet suggestions in your editor, and
              automatically off in games or terminals.
            </p>
          </div>

          <div className="bento-3">
            {BENTO_CASES.map((item, idx) => (
              <motion.article
                key={item.tag}
                className="surface-card bento-card interactive-card"
                initial={{ opacity: 0, y: 10 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.36, delay: idx * 0.04, ease: EASE }}
              >
                <div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span className="hud-tag">{item.tag}</span>
                    <span className="kbd-chip">{item.appFrame}</span>
                  </div>
                  <h3>{item.headline}</h3>
                  <p>{item.body}</p>
                </div>
                <div className="hero-card-code" style={{ marginTop: 0 }}>
                  <div style={{ color: "var(--accent)", marginBottom: 4 }}>{item.shortcut}</div>
                  <div>{item.expansion}</div>
                </div>
              </motion.article>
            ))}
          </div>
        </div>
      </section>

      <section id="architecture" className="section" style={{ paddingTop: 24 }}>
        <div className="container">
          <div className="section-head">
            <div>
              <div className="eyebrow">Speed &amp; Privacy</div>
              <h2 className="section-title">Fast enough to forget it&apos;s even running</h2>
            </div>
            <p className="section-sub">
              Everything happens on your computer in under a hundredth of a millisecond — no
              waiting for servers and no cloud keystroke logging.
            </p>
          </div>

          <div className="eng-2x2">
            {ENGINEERING_GRID.map((tile, idx) => (
              <motion.article
                key={tile.title}
                className="surface-card eng-tile interactive-card"
                initial={{ opacity: 0, y: 10 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.36, delay: (idx % 2) * 0.04, ease: EASE }}
              >
                <div className="eng-tile-top">
                  <span className="hud-tag">{tile.label}</span>
                  <span className="kbd-chip">{tile.metric}</span>
                </div>
                <div>
                  <h3>{tile.title}</h3>
                  <p>{tile.subtitle}</p>
                </div>
              </motion.article>
            ))}
          </div>

          <div style={{ marginTop: 20 }} className="metrics-band">
            <div className="surface-card metric-card">
              <div className="metric-num tnum">
                0.003 <span className="unit">ms</span>
              </div>
              <div className="metric-label">Response per keystroke</div>
            </div>
            <div className="surface-card metric-card">
              <div className="metric-num tnum">
                100% <span className="unit">offline</span>
              </div>
              <div className="metric-label">Zero background network calls</div>
            </div>
            <div className="surface-card metric-card">
              <div className="metric-num tnum">
                9 <span className="unit">langs</span>
              </div>
              <div className="metric-label">82k+ offline dictionary words</div>
            </div>
            <div className="surface-card metric-card">
              <div className="metric-num tnum">
                $10 <span className="unit">/ yr</span>
              </div>
              <div className="metric-label">Or $25 once for Pro lifetime</div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
