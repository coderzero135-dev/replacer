import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { ClientOs, getOsCopy } from "../data/platform";
import { SeasonMode, ThemePreference } from "../data/seasonalTheme";
import {
  APP_VERSION,
  DOWNLOAD_BASE,
  INSTALLER_FILENAMES,
  LEGAL_DOCS,
  LegalDocSpec,
  MICROSOFT_STORE_URL,
} from "../data/siteData";
import { OfflineSceneCard } from "./OfflineSceneCard";

interface FooterCtaProps {
  os?: ClientOs;
  theme?: ThemePreference;
  onThemeChange?: (next: ThemePreference) => void;
  season?: SeasonMode;
  onToggleSeason?: () => void;
  onOpenDownload: () => void;
  onSelectPro: () => void;
  compact?: boolean;
}

export function FooterCta({
  os = "windows",
  theme = "system",
  onThemeChange,
  season = "none",
  onToggleSeason,
  onOpenDownload,
  onSelectPro,
  compact = false,
}: FooterCtaProps) {
  const osCopy = getOsCopy(os);
  const [legalDoc, setLegalDoc] = useState<LegalDocSpec | null>(null);
  const modalCardRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  function closeLegal() {
    setLegalDoc(null);
    previousFocusRef.current?.focus();
  }

  useEffect(() => {
    if (!legalDoc) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const card = modalCardRef.current;
    if (!card) return;

    const getFocusable = () =>
      Array.from(
        card.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );

    getFocusable()[0]?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeLegal();
        return;
      }
      if (e.key === "Tab") {
        const list = getFocusable();
        if (list.length === 0) return;
        const first = list[0];
        const last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [Boolean(legalDoc)]);

  return (
    <footer className="footer">
      <div className="container">
        {!compact && <OfflineSceneCard />}
        {!compact && <div className="footer-top">
          <div>
            <h2 className="display" style={{ margin: 0, fontSize: 25, lineHeight: 1.25 }}>
              Stop fixing the same typos by hand
            </h2>
            <p style={{ margin: "10px 0 20px", color: "var(--muted)", fontSize: 15, maxWidth: "46ch" }}>
              Built in Rust and Tauri 2 by{" "}
              <strong style={{ color: "var(--text)" }}>nips</strong>. Works
              offline on Windows 11 and macOS 13+.
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <button type="button" className="btn-primary btn-sm" onClick={onOpenDownload}>
                Start 14-day free trial
              </button>
              <button type="button" className="btn-secondary btn-sm" onClick={onSelectPro}>
                Pro — $10/yr or $25 once
              </button>
            </div>
          </div>

          <div className="footer-col">
            <h3>Product and verification</h3>
            <ul>
              <li>
                <a href="/#how-it-works">How it works</a>
              </li>
              <li>
                <a href="/features#playground">Live browser demo</a>
              </li>
              <li>
                <a href="/offline-autocorrect-windows/">Offline autocorrect for Windows</a>
              </li>
              <li>
                <a href="/espanso-alternative/">Espanso alternative</a>
              </li>
              <li>
                <a
                  href={MICROSOFT_STORE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Microsoft Store (Windows)
                </a>
              </li>
              <li>
                <a
                  href={`${DOWNLOAD_BASE}/${INSTALLER_FILENAMES.windowsSums}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Windows SHA-256 checksums
                </a>
              </li>
              <li>
                <a
                  href={`${DOWNLOAD_BASE}/${INSTALLER_FILENAMES.macosSums}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  macOS SHA-256 checksums
                </a>
              </li>
              <li>
                <a
                  href="https://github.com/coderzero135-dev/replacer/releases"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Release changelog (v{APP_VERSION})
                </a>
              </li>
            </ul>
          </div>

          <div className="footer-col">
            <h3>Privacy and legal</h3>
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
                  Privacy policy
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
                  Software license terms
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
                  30-day refund policy
                </button>
              </li>
              <li>
                <a href="mailto:support@replacer.space">support@replacer.space</a>
              </li>
              <li>
                <a
                  href="https://discord.gg/r82ksjDGQn"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Discord community
                </a>
              </li>
            </ul>
          </div>

          <div className="footer-col">
            <h3>Appearance</h3>
            <div style={{ display: "grid", gap: 10 }}>
              {onThemeChange && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }} role="group" aria-label="Color theme">
                  {(["system", "light", "dark"] as ThemePreference[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className="pg-chip-btn"
                      aria-pressed={theme === opt}
                      onClick={() => onThemeChange(opt)}
                    >
                      {opt === "system" ? "System" : opt === "light" ? "Light" : "Dark"}
                    </button>
                  ))}
                </div>
              )}
              {onToggleSeason && (
                <div>
                  <button
                    type="button"
                    className="pg-chip-btn"
                    aria-pressed={season === "christmas"}
                    onClick={onToggleSeason}
                  >
                    Winter snow: {season === "christmas" ? "On" : "Off"}
                  </button>
                </div>
              )}
              <span className="mono" style={{ fontSize: 12.5, color: "var(--muted)" }}>
                Pause shortcut: {osCopy.pauseShortcut}
              </span>
            </div>
          </div>
        </div>}

        <div className="footer-bottom">
          <span>© 2026 nips · Replacer (replacer.space)</span>
          <span>Windows 11 and macOS 13+ · Offline desktop utility</span>
        </div>
      </div>

      <AnimatePresence>
        {legalDoc && (
          <motion.div
            className="modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeLegal}
          >
            <motion.div
              ref={modalCardRef}
              className="modal-card"
              role="dialog"
              aria-modal="true"
              aria-label={legalDoc.title}
              initial={{ opacity: 0, scale: 0.98, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, y: 4 }}
              transition={{ duration: 0.18 }}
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
                <span className="badge-tag">{legalDoc.tag}</span>
                <button
                  type="button"
                  className="pg-chip-btn"
                  onClick={closeLegal}
                >
                  Close
                </button>
              </div>
              <h3 className="display" style={{ margin: "14px 0 12px", fontSize: 20 }}>
                {legalDoc.title}
              </h3>
              <ul className="price-features">
                {legalDoc.points.map((pt) => (
                  <li key={pt}>
                    <span className="price-check" aria-hidden="true">
                      +
                    </span>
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
