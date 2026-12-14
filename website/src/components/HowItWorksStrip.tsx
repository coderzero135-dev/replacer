import { COMPLETE_FEATURE_CARDS, HOW_IT_WORKS_STEPS } from "../data/siteData";

export function HowItWorksStrip() {
  return (
    <section id="how-it-works" className="section">
      <div className="container">
        <div className="section-head centered">
          <div className="eyebrow">Simple 3-Step Setup</div>
          <h2 className="section-title">How Replacer works on your computer</h2>
          <p className="section-sub">
            Install once in 10 seconds, type normally in any app, and optionally manage your license
            or backups on replacer.space — without giving the desktop app internet access.
          </p>
        </div>

        <div className="steps-3-grid">
          {HOW_IT_WORKS_STEPS.map((item) => (
            <article key={item.step} className="surface-card step-card">
              <div className="step-badge-row">
                <span className="step-num-pill tnum">Step {item.step}</span>
                <span className="kbd-chip">{item.tag}</span>
              </div>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </article>
          ))}
        </div>

        <div className="section-head centered" style={{ marginTop: 64 }}>
          <div className="eyebrow">All Features Included</div>
          <h2 className="section-title">Everything you need for fast, mistake-free typing</h2>
          <p className="section-sub">
            Built for writers, support teams, students, and developers — clean defaults out of the
            box, full control when you want it.
          </p>
        </div>

        <div className="feature-6-grid">
          {COMPLETE_FEATURE_CARDS.map((feat) => (
            <article key={feat.title} className="surface-card feature-tile">
              <div className="feature-tile-head">
                <span className="hud-tag">{feat.category}</span>
                {feat.example && (
                  <span className="mono feature-example">{feat.example}</span>
                )}
              </div>
              <h3>{feat.title}</h3>
              <p>{feat.description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
