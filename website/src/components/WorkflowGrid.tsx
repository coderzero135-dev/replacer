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
              <div className="eyebrow">04 — APP-AWARE AUTOMATION</div>
              <h2 className="section-title">SYSTEM-WIDE IN EVERY APP</h2>
            </div>
            <p className="section-sub">
              Full autocorrect and macros in support chat, Suggest Only inside your IDE, and hard
              Off inside games and shells.
            </p>
          </div>

          <div className="bento-3">
            {BENTO_CASES.map((item) => (
              <article key={item.tag} className="eng-box bento-card">
                <span className="corner-tick tl" />
                <span className="corner-tick tr" />
                <span className="corner-tick bl" />
                <span className="corner-tick br" />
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

      <section id="architecture" className="section" style={{ paddingTop: 20 }}>
        <div className="container">
          <svg
            className="waveform-divider"
            viewBox="0 0 1200 76"
            fill="none"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient
                id="waveGlow"
                x1="0"
                y1="0"
                x2="1200"
                y2="0"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="transparent" />
                <stop offset="22%" stopColor="var(--accent)" stopOpacity="0.45" />
                <stop offset="50%" stopColor="var(--accent)" stopOpacity="1" />
                <stop offset="78%" stopColor="var(--accent)" stopOpacity="0.45" />
                <stop offset="100%" stopColor="transparent" />
              </linearGradient>
            </defs>
            <path
              d="M0 38 H320 L345 20 L368 56 L392 14 L418 62 L444 26 L468 48 L496 38 H704 L728 24 L752 54 L778 16 L804 60 L828 26 L852 46 L876 38 H1200"
              stroke="url(#waveGlow)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          <div className="section-head">
            <div>
              <div className="eyebrow">06 — RUST ARCHITECTURE</div>
              <h2 className="section-title">ENGINEERED FOR ZERO COMPROMISE</h2>
            </div>
            <p className="section-sub">
              Every crate separates pure unit-tested autocorrect &amp; macro logic from OS hook
              layers, SQLite storage, and Tauri UI.
            </p>
          </div>

          <div className="eng-2x2">
            {ENGINEERING_GRID.map((tile) => (
              <article key={tile.index} className="eng-box eng-tile">
                <span className="corner-tick tl" />
                <span className="corner-tick tr" />
                <span className="corner-tick bl" />
                <span className="corner-tick br" />
                <div className="eng-tile-top">
                  <span className="hud-tag">MODULE {tile.index}</span>
                  <span className="kbd-chip">{tile.metric}</span>
                </div>
                <div>
                  <h3>{tile.title}</h3>
                  <p>{tile.subtitle}</p>
                </div>
              </article>
            ))}
          </div>

          <div style={{ marginTop: 28 }} className="metrics-band">
            <div className="eng-box metric-card is-active">
              <span className="corner-tick tl" />
              <span className="corner-tick tr" />
              <span className="corner-tick bl" />
              <span className="corner-tick br" />
              <div className="metric-num tnum">
                2.52 <span className="unit">µs</span>
              </div>
              <div className="metric-label">CRITERION KEY PATH MEAN</div>
            </div>
            <div className="eng-box metric-card">
              <span className="corner-tick tl" />
              <span className="corner-tick tr" />
              <span className="corner-tick bl" />
              <span className="corner-tick br" />
              <div className="metric-num tnum">
                0 <span className="unit">HTTP</span>
              </div>
              <div className="metric-label">NETWORK CRATES IN CARGO.LOCK</div>
            </div>
            <div className="eng-box metric-card">
              <span className="corner-tick tl" />
              <span className="corner-tick tr" />
              <span className="corner-tick bl" />
              <span className="corner-tick br" />
              <div className="metric-num tnum">
                100<span className="unit">%</span>
              </div>
              <div className="metric-label">LOCAL SQLITE + OFFLINE VAULT</div>
            </div>
            <div className="eng-box metric-card">
              <span className="corner-tick tl" />
              <span className="corner-tick tr" />
              <span className="corner-tick bl" />
              <span className="corner-tick br" />
              <div className="metric-num tnum">
                24<span className="unit">/24</span>
              </div>
              <div className="metric-label">WORKSPACE TESTS PASSING</div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
