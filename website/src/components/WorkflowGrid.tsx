import {
  APP_MARQUEE,
  BENTO_CASES,
  ENGINEERING_GRID,
} from "../data/siteData";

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
            {BENTO_CASES.map((item) => (
              <article key={item.tag} className="surface-card bento-card">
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
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="architecture" className="section" style={{ paddingTop: 24 }}>
        <div className="container">
          <div className="section-head">
            <div>
              <div className="eyebrow">Under the hood</div>
              <h2 className="section-title">Built in Rust to stay invisible while you type</h2>
            </div>
            <p className="section-sub">
              Clean separation between the tiny OS keyboard hook, dictionary engine, local SQLite
              vault, and Tauri desktop window.
            </p>
          </div>

          <div className="eng-2x2">
            {ENGINEERING_GRID.map((tile) => (
              <article key={tile.title} className="surface-card eng-tile">
                <div className="eng-tile-top">
                  <span className="hud-tag">{tile.label}</span>
                  <span className="kbd-chip">{tile.metric}</span>
                </div>
                <div>
                  <h3>{tile.title}</h3>
                  <p>{tile.subtitle}</p>
                </div>
              </article>
            ))}
          </div>

          <div style={{ marginTop: 20 }} className="metrics-band">
            <div className="surface-card metric-card">
              <div className="metric-num tnum">
                3.30 <span className="unit">µs</span>
              </div>
              <div className="metric-label">Mean key-path latency</div>
            </div>
            <div className="surface-card metric-card">
              <div className="metric-num tnum">
                0 <span className="unit">HTTP</span>
              </div>
              <div className="metric-label">Network crates or telemetry</div>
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
