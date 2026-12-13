import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { LEGAL_DOCS, LegalDocSpec } from "../data/siteData";

interface FooterCtaProps {
  onOpenDownload: () => void;
  onSelectPro: () => void;
}

export function FooterCta({ onOpenDownload, onSelectPro }: FooterCtaProps) {
  const [legalDoc, setLegalDoc] = useState<LegalDocSpec | null>(null);

  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-top">
          <div>
            <h2 className="display" style={{ margin: 0, fontSize: 22, lineHeight: 1.35 }}>
              STOP FIXING TYPOS BY HAND.
              <br />
              OWN YOUR WORKFLOW.
            </h2>
            <p style={{ margin: "12px 0 20px", color: "var(--muted)", fontSize: 14 }}>
              Offline autocorrect + macro expansion engineered in Rust &amp; Tauri 2 by{" "}
              <strong style={{ color: "var(--text)" }}>nips</strong>. Instant setup on Windows 11
              and macOS 13+.
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <button type="button" className="btn-white" onClick={onOpenDownload}>
                Download Core Free &gt;&gt;
              </button>
              <button type="button" className="btn-ghost" onClick={onSelectPro}>
                Pro License $19
              </button>
            </div>
          </div>

          <div className="footer-col">
            <h4>Product</h4>
            <ul>
              <li>
                <a href="#walkthrough">Autocorrect &amp; Macros</a>
              </li>
              <li>
                <a href="#showcase">Desktop App Tour</a>
              </li>
              <li>
                <a href="#playground">Live Playground</a>
              </li>
              <li>
                <a href="#comparison">Replacer vs Alternatives</a>
              </li>
              <li>
                <a href="#pricing">Pricing</a>
              </li>
            </ul>
          </div>

          <div className="footer-col">
            <h4>Privacy &amp; Legal</h4>
            <ul>
              <li>
                <button
                  type="button"
                  style={{
                    background: "none",
                    border: 0,
                    padding: 0,
                    color: "inherit",
                    cursor: "pointer",
                  }}
                  onClick={() => setLegalDoc(LEGAL_DOCS.privacy)}
                >
                  Privacy Policy (Air-Gapped)
                </button>
              </li>
              <li>
                <button
                  type="button"
                  style={{
                    background: "none",
                    border: 0,
                    padding: 0,
                    color: "inherit",
                    cursor: "pointer",
                  }}
                  onClick={() => setLegalDoc(LEGAL_DOCS.terms)}
                >
                  Software License Terms
                </button>
              </li>
              <li>
                <button
                  type="button"
                  style={{
                    background: "none",
                    border: 0,
                    padding: 0,
                    color: "inherit",
                    cursor: "pointer",
                  }}
                  onClick={() => setLegalDoc(LEGAL_DOCS.refund)}
                >
                  30-Day Refund Policy
                </button>
              </li>
              <li>
                <a href="#architecture">Zero HTTP Crates Proof</a>
              </li>
            </ul>
          </div>

          <div className="footer-col">
            <h4>Support</h4>
            <ul>
              <li>
                <a href="#faq">General &amp; Technical FAQ</a>
              </li>
              <li>
                <a href="mailto:support@replacer.space">support@replacer.space</a>
              </li>
              <li>
                <a href="#pricing">Windows NSIS / MSI</a>
              </li>
              <li>
                <a href="#pricing">macOS Universal DMG</a>
              </li>
              <li>
                <span className="mono" style={{ color: "var(--accent)", fontSize: 12 }}>
                  Pause: Ctrl+Alt+A
                </span>
              </li>
            </ul>
          </div>
        </div>

        <div className="footer-wordmark-wrap">
          <div className="footer-giant-word">REPLACER</div>

          <svg
            width="160"
            height="86"
            viewBox="0 0 160 86"
            fill="none"
            aria-hidden="true"
            style={{ opacity: 0.72, flex: "none" }}
          >
            <path
              d="M12 30 L34 12 H146 L124 30 Z"
              stroke="var(--accent)"
              strokeWidth="1.2"
              fill="rgba(255,255,255,0.03)"
            />
            <rect
              x="12"
              y="30"
              width="112"
              height="44"
              rx="6"
              stroke="rgba(255,255,255,0.28)"
              strokeWidth="1.2"
              fill="rgba(18,18,20,0.86)"
            />
            <path
              d="M124 30 L146 12 V56 L124 74 Z"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1.2"
              fill="rgba(255,255,255,0.02)"
            />
            <text
              x="68"
              y="56"
              textAnchor="middle"
              fill="var(--accent)"
              fontSize="11"
              fontFamily="JetBrains Mono, monospace"
              letterSpacing="2"
            >
              SPACE
            </text>
          </svg>

          <div className="footer-stamp">© 2026 NIPS · REPLACER</div>
        </div>
      </div>

      <AnimatePresence>
        {legalDoc && (
          <motion.div
            className="modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLegalDoc(null)}
          >
            <motion.div
              className="modal-card"
              role="dialog"
              aria-modal="true"
              aria-label={legalDoc.title}
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <span className="hud-tag">{legalDoc.tag}</span>
                <button
                  type="button"
                  className="pg-chip-btn"
                  onClick={() => setLegalDoc(null)}
                >
                  Close
                </button>
              </div>
              <h3 className="display" style={{ margin: "14px 0 12px", fontSize: 18 }}>
                {legalDoc.title}
              </h3>
              <ul className="price-features">
                {legalDoc.points.map((pt) => (
                  <li key={pt}>
                    <span className="price-check">+</span>
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </footer>
  );
}
