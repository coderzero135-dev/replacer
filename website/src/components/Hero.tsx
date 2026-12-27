import { motion } from "motion/react";
import { ClientOs, getOsCopy } from "../data/platform";
import { LiveTypingReel } from "./LiveTypingReel";

interface HeroProps {
  os?: ClientOs;
  onOpenDownload: () => void;
  onSelectPro: () => void;
}

const EASE = [0.22, 1, 0.36, 1] as const;

export function Hero({ os = "windows", onOpenDownload, onSelectPro }: HeroProps) {
  const osCopy = getOsCopy(os);
  return (
    <section id="top" className="hero">
      <div className="container hero-grid">
        <div>
          <div className="hero-kicker">
            <span>{osCopy.versionLabel}</span>
            <span aria-hidden="true">·</span>
            <span>Also on {osCopy.otherVersionLabel}</span>
            <span aria-hidden="true">·</span>
            <span>No background network requests</span>
          </div>

          <h1 className="hero-h1">
            Fix typos as you type and expand text shortcuts
          </h1>

          <p className="hero-sub">
            Offline spelling repair and custom shortcuts that work across your
            {osCopy.isMac ? " Mac" : " desktop"} apps.
          </p>

          <div className="hero-actions">
            <button type="button" className="btn-primary" onClick={onOpenDownload}>
              {osCopy.downloadButtonLabel}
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
            <span>Replacer · Live preview</span>
            </div>
            <span className="mono" style={{ fontSize: 12 }}>
            Pause: {osCopy.pauseShortcut}
            </span>
          </div>

          <div className="hero-preview-body">
            <LiveTypingReel os={os} />
          </div>
        </motion.div>
      </div>
    </section>
  );
}
