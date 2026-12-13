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
          <span>Windows 11 &amp; macOS 13+ · Works completely offline</span>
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
          System-wide autocorrect, smart casing fixes, and text shortcuts for every app on your
          computer. Built in Rust by nips — fast, local, and one payment instead of a subscription.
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
              v0.1.0
            </span>
          </button>
          <button type="button" className="btn-ghost" onClick={onSelectPro}>
            Buy Pro — $19 once
          </button>
        </motion.div>

        <div className="hero-guarantees">
          <span>Windows (.exe / .msi · 3.64 MiB)</span>
          <span>·</span>
          <span>macOS Universal (.dmg · 9.39 MiB)</span>
          <span>·</span>
          <span>No account required</span>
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
                <strong>Offline SymSpell autocorrect</strong>
                <span>Fixes spelling, standalone &quot;i&quot;, double caps, and punctuation spacing.</span>
              </div>
              <div className="hero-note-item">
                <strong>Dynamic text snippets</strong>
                <span>Adapts case automatically with &#123;date&#125;, &#123;&#123;cursor&#125;&#125;, and fast paste.</span>
              </div>
              <div className="hero-note-item">
                <strong>Undo &amp; learn in 2 seconds</strong>
                <span>Press Backspace right after a fix to revert; twice teaches Word Guard.</span>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
