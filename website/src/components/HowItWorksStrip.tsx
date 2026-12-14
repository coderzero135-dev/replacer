import { motion } from "motion/react";
import { COMPLETE_FEATURE_CARDS, HOW_IT_WORKS_STEPS } from "../data/siteData";

const EASE = [0.32, 0.72, 0, 1] as const;

export function HowItWorksStrip() {
  return (
    <section id="how-it-works" className="section">
      <div className="container">
        <motion.div
          className="section-head centered"
          initial={{ opacity: 0, y: 10 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.35 }}
          transition={{ duration: 0.38, ease: EASE }}
        >
          <div className="eyebrow">Simple 3-Step Setup</div>
          <h2 className="section-title">How Replacer works on your computer</h2>
          <p className="section-sub">
            Install once in 10 seconds, type normally in any app, and optionally manage your license
            or backups on replacer.space — without giving the desktop app internet access.
          </p>
        </motion.div>

        <div className="steps-3-grid">
          {HOW_IT_WORKS_STEPS.map((item, idx) => (
            <motion.article
              key={item.step}
              className="surface-card step-card interactive-card"
              initial={{ opacity: 0, y: 10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.36, delay: idx * 0.05, ease: EASE }}
            >
              <div className="step-badge-row">
                <span className="step-num-pill tnum">Step {item.step}</span>
                <span className="kbd-chip">{item.tag}</span>
              </div>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </motion.article>
          ))}
        </div>

        <motion.div
          className="section-head centered"
          style={{ marginTop: 64 }}
          initial={{ opacity: 0, y: 10 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.35 }}
          transition={{ duration: 0.38, ease: EASE }}
        >
          <div className="eyebrow">All Features Included</div>
          <h2 className="section-title">Everything you need for fast, mistake-free typing</h2>
          <p className="section-sub">
            Built for writers, support teams, students, and developers — clean defaults out of the
            box, full control when you want it.
          </p>
        </motion.div>

        <div className="feature-6-grid">
          {COMPLETE_FEATURE_CARDS.map((feat, idx) => (
            <motion.article
              key={feat.title}
              className="surface-card feature-tile interactive-card"
              initial={{ opacity: 0, y: 10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.34, delay: (idx % 3) * 0.04, ease: EASE }}
            >
              <div className="feature-tile-head">
                <span className="hud-tag">{feat.category}</span>
                {feat.example && (
                  <span className="mono feature-example">{feat.example}</span>
                )}
              </div>
              <h3>{feat.title}</h3>
              <p>{feat.description}</p>
            </motion.article>
          ))}
        </div>
      </div>
    </section>
  );
}
