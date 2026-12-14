import { motion } from "motion/react";

interface HeroProps {
  onOpenDownload: () => void;
  onSelectPro: () => void;
}

export function Hero({ onOpenDownload, onSelectPro }: HeroProps) {
  return (
    <section id="top" className="hero">
      <div className="container hero-stage">
        <motion.div
          className="hero-kicker"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, ease: [0.32, 0.72, 0, 1] }}
        >
          <span className="kicker-dot" />
          <span>Windows 11 &amp; macOS 13+ · 100% Offline &amp; Private</span>
        </motion.div>

        <motion.h1
          className="hero-h1"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.44, delay: 0.04, ease: [0.32, 0.72, 0, 1] }}
        >
          Fix typos as you type.{" "}
          <span className="accent-word">Expand snippets</span> anywhere.
        </motion.h1>

        <motion.p
          className="hero-sub"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.44, delay: 0.08, ease: [0.32, 0.72, 0, 1] }}
        >
          Automatic spellcheck, smart capitalization, and reusable text shortcuts across every app on
          your PC or Mac — fast, private on your device, and free to start ($10/yr or $25 lifetime).
        </motion.p>

        <motion.div
          className="hero-actions"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.44, delay: 0.12, ease: [0.32, 0.72, 0, 1] }}
        >
          <button type="button" className="btn-white" onClick={onOpenDownload}>
            <span>Download Free</span>
            <span className="mono" style={{ fontSize: 11.5, opacity: 0.65 }}>
              v0.1.1
            </span>
          </button>
          <button type="button" className="btn-ghost" onClick={onSelectPro}>
            Get Pro — $10/yr or $25 lifetime
          </button>
        </motion.div>

        <div className="hero-guarantees">
          <span>Windows (.exe / .msi)</span>
          <span>macOS Universal (.dmg)</span>
          <span>9 languages · 82k words offline</span>
        </div>

        <motion.div
          className="hero-preview-shell"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.16, ease: [0.32, 0.72, 0, 1] }}
        >
          <div className="hero-preview-bar">
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span className="win-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span>Slack · #general</span>
            </div>
            <span className="mono" style={{ fontSize: 11.5 }}>
              Pause anytime: Ctrl+Alt+A
            </span>
          </div>

          <div className="hero-preview-body">
            <div className="hero-composer-box">
              <div>
                <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8 }}>
                  While typing normally across any app:
                </div>
                <div className="hero-composer-line">
                  <span className="hero-fixed-chip">This</span> release is{" "}
                  <span className="hero-fixed-chip">definitely</span> ready —{" "}
                  <span className="hero-fixed-chip">on my way</span> to send the build now
                </div>
                <div
                  className="mono"
                  style={{ marginTop: 10, fontSize: 12, color: "var(--muted)" }}
                >
                  Typed: <span style={{ opacity: 0.8 }}>THis</span> ·{" "}
                  <span style={{ opacity: 0.8 }}>definately</span> ·{" "}
                  <span style={{ opacity: 0.8 }}>omw + Space</span>
                </div>
              </div>

              <div>
                <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 6 }}>
                  Caret suggestion pill (never steals focus)
                </div>
                <div className="mini-pill">
                  <span className="mini-pill-chip top">
                    <span>tomorrow</span>
                    <span className="kbd-chip">Tab</span>
                  </span>
                  <span className="mini-pill-chip">
                    <span>tonight</span>
                    <span className="kbd-chip">Alt+2</span>
                  </span>
                  <span className="mini-pill-chip">
                    <span>today</span>
                    <span className="kbd-chip">Alt+3</span>
                  </span>
                </div>
              </div>
            </div>

            <div className="hero-notes-stack">
              <div className="hero-note-item">
                <strong>Fixes spelling &amp; capitalization in 9 languages</strong>
                <span>Repairs typos, lowercase &quot;i&quot;, double caps like THis, and stray spaces.</span>
              </div>
              <div className="hero-note-item">
                <strong>Expands shortcuts in Discord, Gmail &amp; Word</strong>
                <span>Turn short triggers into full paragraphs with dates, clipboard &amp; cursor placement.</span>
              </div>
              <div className="hero-note-item">
                <strong>1-tap undo &amp; automatic password privacy</strong>
                <span>Hit Backspace within 2s to revert; undo twice to teach Word Guard permanently.</span>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
