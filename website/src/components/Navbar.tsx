import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { PALETTES, SitePalette } from "../data/siteData";

interface NavbarProps {
  palette: SitePalette;
  onPaletteChange: (next: SitePalette) => void;
  onOpenDownload: () => void;
}

export function Navbar({ palette, onPaletteChange, onOpenDownload }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="nav-wrap">
      <div className="nav-inner">
        <div className="nav-links" aria-label="Primary navigation">
          <button
            type="button"
            className="mobile-menu-btn"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
          >
            ☰
          </button>
          <a className="nav-link" href="#walkthrough">
            Features
          </a>
          <a className="nav-link" href="#playground">
            Playground
          </a>
          <a className="nav-link" href="#architecture">
            Engine
          </a>
          <a className="nav-link" href="#pricing">
            Pricing
          </a>
          <a className="nav-link" href="#portal">
            Account
          </a>
          <a className="nav-link" href="#faq">
            FAQ
          </a>
        </div>

        <button
          type="button"
          className="mobile-menu-btn"
          aria-label="Open menu"
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((v) => !v)}
        >
          ☰
        </button>

        <a className="nav-brand" href="#top" aria-label="Replacer home">
          <span className="nav-brand-icon" aria-hidden="true">
            <img
              src="/replacer-icon.png"
              alt=""
              width={28}
              height={28}
              style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 7 }}
            />
          </span>
          <span className="nav-brand-word">Replacer</span>
        </a>

        <div className="nav-right">
          <div className="palette-switch" role="group" aria-label="Accent palette">
            {(Object.keys(PALETTES) as SitePalette[]).map((id) => {
              const p = PALETTES[id];
              return (
                <button
                  key={id}
                  type="button"
                  className="palette-dot-btn"
                  title={`${p.label} palette`}
                  aria-label={`${p.label} theme`}
                  aria-pressed={palette === id}
                  onClick={() => onPaletteChange(id)}
                >
                  <span style={{ background: p.accent }} />
                </button>
              );
            })}
          </div>
          <a className="nav-link nav-try-live" href="#playground" style={{ fontSize: 13 }}>
            Try live
          </a>
          <button type="button" className="btn-white nav-cta" onClick={onOpenDownload}>
            Download
          </button>
        </div>
      </div>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            className="mobile-drawer"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
          >
            <a href="#walkthrough" onClick={() => setMobileOpen(false)}>
              Features
            </a>
            <a href="#playground" onClick={() => setMobileOpen(false)}>
              Live Playground
            </a>
            <a href="#architecture" onClick={() => setMobileOpen(false)}>
              Architecture &amp; Benchmarks
            </a>
            <a href="#pricing" onClick={() => setMobileOpen(false)}>
              Pricing &amp; Licenses
            </a>
            <a href="#portal" onClick={() => setMobileOpen(false)}>
              Account &amp; Vault
            </a>
            <a href="#faq" onClick={() => setMobileOpen(false)}>
              FAQ
            </a>
            <div style={{ display: "flex", gap: 8, paddingTop: 6 }}>
              {(Object.keys(PALETTES) as SitePalette[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  className="pg-chip-btn"
                  aria-pressed={palette === id}
                  onClick={() => onPaletteChange(id)}
                >
                  {PALETTES[id].label}
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
