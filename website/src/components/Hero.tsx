import { motion } from "motion/react";
import { useState } from "react";

interface HeroProps {
  onOpenDownload: () => void;
  onSelectPro: () => void;
}

export function Hero({ onOpenDownload, onSelectPro }: HeroProps) {
  const [copiedCmd, setCopiedCmd] = useState(false);

  function copyQuickCmd() {
    navigator.clipboard?.writeText("winget install Replacer.Replacer");
    setCopiedCmd(true);
    window.setTimeout(() => setCopiedCmd(false), 2200);
  }

  return (
    <section id="top" className="hero">
      <div className="container hero-stage">
        <motion.div
          className="promo-strip"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, ease: [0.32, 0.72, 0, 1] }}
        >
          <span className="promo-badge">FOUNDER DEAL · 35% OFF</span>
          <span>
            Get Pro Lifetime for <strong style={{ color: "#fff" }}>$19</strong>{" "}
            <span style={{ textDecoration: "line-through", opacity: 0.6 }}>$29</span> · Or start Core Free
          </span>
        </motion.div>

        <motion.div
          className="hero-kicker"
          style={{ textTransform: "none" }}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
        >
          <span className="kicker-dot" />
          <span>AUTOCORRECT + TEXT EXPANSION · 2.52 µs · 100% OFFLINE</span>
        </motion.div>

        <motion.h1
          className="hero-h1"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.48, delay: 0.05, ease: [0.32, 0.72, 0, 1] }}
        >
          <span className="accent-word">AUTOCORRECT</span> EVERY TYPO. EXPAND EVERY MACRO.
        </motion.h1>

        <motion.p
          className="hero-sub"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.48, delay: 0.1, ease: [0.32, 0.72, 0, 1] }}
        >
          Instant SymSpell offline autocorrect, smart casing cleanup, case-adaptive text macros,
          and a zero-focus caret suggestion pill across every Windows &amp; macOS app — built in
          Rust by nips.
        </motion.p>

        <motion.div
          className="hero-actions"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.48, delay: 0.16, ease: [0.32, 0.72, 0, 1] }}
        >
          <button type="button" className="btn-white" onClick={onOpenDownload}>
            <span>Download Core Free</span>
            <span className="mono" style={{ fontSize: 11, opacity: 0.7 }}>
              v0.1.0
            </span>
          </button>
          <button type="button" className="btn-ghost" onClick={onSelectPro}>
            Get Pro Lifetime — $19
          </button>
        </motion.div>

        <div className="hero-cli-bar">
          <span style={{ color: "var(--accent)" }}>$</span>
          <span>Replacer_0.1.0_x64-setup.exe (3.50 MiB) · Universal DMG</span>
          <button
            type="button"
            className="pg-chip-btn"
            style={{ padding: "4px 10px" }}
            onClick={copyQuickCmd}
          >
            {copiedCmd ? "Copied" : "Copy CLI"}
          </button>
        </div>

        <div className="hero-guarantees">
          <span>✓ Free Forever Core</span>
          <span>✓ No Account or Credit Card</span>
          <span>✓ 30-Day Money-Back Guarantee</span>
          <span>✓ Windows 11 &amp; macOS 13+</span>
        </div>

        <motion.div
          className="hero-deck"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, delay: 0.22, ease: [0.32, 0.72, 0, 1] }}
        >
          <article className="hero-card left">
            <div className="hud-tag">01 // SYMSPELL AUTOCORRECT</div>
            <div className="hero-card-title">Instant spelling &amp; casing cleanup</div>
            <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
              Fixes typos with Conservative, Balanced, or Bold aggressiveness plus &quot;i&quot;,
              double-caps, and Caps Lock inversion.
            </p>
            <div className="hero-card-code">
              <span>definately</span>
              <span className="hero-card-arrow">-&gt;</span>
              <span style={{ color: "var(--text)" }}>definitely</span>
              <br />
              <span>hELLO / THis</span>
              <span className="hero-card-arrow">-&gt;</span>
              <span style={{ color: "var(--text)" }}>Hello / This</span>
            </div>
          </article>

          <article className="hero-card center">
            <div className="hud-tag">02 // ZERO-FOCUS CARET PILL</div>
            <div className="hero-card-title">Live predictions at your cursor</div>
            <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
              Borderless UIA &amp; AX caret pill never steals window focus. Accept picks cleanly
              with Tab or Alt+1..3.
            </p>
            <div className="mini-pill">
              <span className="mini-pill-chip top">
                <span>definitely</span>
                <span className="kbd-chip">Tab</span>
              </span>
              <span className="mini-pill-chip">
                <span>default</span>
                <span className="kbd-chip">Alt+2</span>
              </span>
              <span className="mini-pill-chip">
                <span>define</span>
                <span className="kbd-chip">Alt+3</span>
              </span>
            </div>
          </article>

          <article className="hero-card right">
            <div className="hud-tag">03 // MACROS + WORD GUARD</div>
            <div className="hero-card-title">Adaptive macros &amp; instant undo</div>
            <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
              Matches omw / Omw / OMW with dates &amp; cursors, and Backspace twice teaches Word
              Guard your slang.
            </p>
            <div className="hero-card-code">
              <span>omw + Space</span>
              <span className="hero-card-arrow">-&gt;</span>
              <span style={{ color: "var(--text)" }}>on my way</span>
              <br />
              <span>HTTP crates: 0 · Hook:</span>
              <span className="hero-card-arrow">2.52 µs</span>
            </div>
          </article>
        </motion.div>
      </div>
    </section>
  );
}
