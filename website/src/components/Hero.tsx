import { motion } from "motion/react";
import { APP_VERSION } from "../data/siteData";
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
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42, ease: EASE }}
        >
          <div className="hero-kicker">
            <span>Windows 11 and macOS 13+</span>
            <span aria-hidden="true">·</span>
            <span>No networking code in the desktop app</span>
          </div>

          <h1 className="hero-h1">
            Fix typos as you type.{" "}
            <span className="accent-word">Expand snippets</span> anywhere.
          </h1>

          <p className="hero-sub">
            Offline spelling repair, smart capitalization, and custom text
            shortcuts that work in every desktop app on a 14-day free trial,
            then $10 a year or $25 once.
          </p>

          <div className="hero-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={onOpenDownload}
            >
              <span>Start 14-day free trial</span>
              <span className="mono" style={{ fontSize: 12.5, opacity: 0.85 }}>
                v{APP_VERSION}
              </span>
            </button>

            <a className="hero-text-link" href="#trust">
              How we handle your typing
            </a>
          </div>

          <div className="hero-meta">
            <span>14-day full trial, no card needed</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onSelectPro}
              style={{
                background: "none",
                border: 0,
                padding: 0,
                fontSize: "inherit",
                color: "var(--text-soft)",
                textDecoration: "underline",
                textUnderlineOffset: "3px",
                cursor: "pointer",
              }}
            >
              Compare $10/yr or $25 lifetime
            </button>
          </div>
        </motion.div>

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
              <span>Slack · #general</span>
            </div>
            <span className="mono" style={{ fontSize: 12 }}>
              Pause anytime: Ctrl+Alt+A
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
