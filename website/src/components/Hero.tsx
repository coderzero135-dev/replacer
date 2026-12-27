import { motion } from "motion/react";
import { LiveTypingReel } from "./LiveTypingReel";

interface HeroProps {
  onOpenDownload: () => void;
  onSelectPro: () => void;
}

const EASE = [0.32, 0.72, 0, 1] as const;

export function Hero({ onOpenDownload, onSelectPro }: HeroProps) {
  return (
    <section id="top" className="hero">
      <div className="container hero-grid">
        <div>
          <div className="hero-kicker">
            <span>Windows 11 and macOS 13+</span>
            <span aria-hidden="true">·</span>
            <span>No background network requests</span>
          </div>

          <h1 className="hero-h1">
            Replacer fixes typos as you type and expands text shortcuts.
          </h1>

          <p className="hero-sub">
            Offline spelling repair and custom shortcuts that work across your
            desktop apps.
          </p>

          <div className="hero-actions">
            <button type="button" className="btn-primary" onClick={onOpenDownload}>
              Start free trial
            </button>

            <a className="hero-text-link" href="#trust">
              How we handle your typing
            </a>
          </div>

          <div className="hero-meta">
            <span>14 days, no card needed</span>
            <span aria-hidden="true">·</span>
            <button type="button" className="hero-price-link" onClick={onSelectPro}>
              $10/year or $25 once
            </button>
          </div>
        </div>

        <motion.div
          className="hero-preview-shell"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.48, delay: 0.06, ease: EASE }}
          aria-label="Animated preview of Replacer fixing typos and expanding snippets"
        >
          <div className="hero-preview-bar">
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span className="win-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            <span>Text entry example</span>
            </div>
            <span className="mono" style={{ fontSize: 12 }}>
            Pause: Ctrl+Alt+A
            </span>
          </div>

          <div className="hero-preview-body">
            <LiveTypingReel />
          </div>
        </motion.div>
      </div>
    </section>
  );
}
