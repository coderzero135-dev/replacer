import { useEffect, useRef, useState } from "react";

import { ClientOs, getOsCopy } from "../data/platform";

interface NavbarProps {
  os?: ClientOs;
  onOpenDownload: () => void;
}

const NAV_LINKS = [
  { href: "/features", label: "Features" },
  { href: "/#pricing", label: "Pricing" },
  { href: "/#faq", label: "FAQ" },
  { href: "/account", label: "Account" },
] as const;

export function Navbar({ os = "windows", onOpenDownload }: NavbarProps) {
  const osCopy = getOsCopy(os);
  const [mobileOpen, setMobileOpen] = useState(false);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    const drawer = drawerRef.current;
    if (!drawer) return;

    const getFocusable = () =>
      Array.from(
        drawer.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );

    const focusables = getFocusable();
    focusables[0]?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        setMobileOpen(false);
        toggleBtnRef.current?.focus();
        return;
      }
      if (e.key === "Tab") {
        const current = getFocusable();
        if (current.length === 0) return;
        const first = current[0];
        const last = current[current.length - 1];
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
  }, [mobileOpen]);

  return (
    <header className="nav-wrap">
      <div className="nav-inner">
        <a className="nav-brand" href="/" aria-label="Replacer home">
          <span className="nav-brand-icon" aria-hidden="true">
            <img
              src="/replacer-icon.png"
              alt=""
              width={30}
              height={30}
              decoding="async"
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
          </span>
          <span>Replacer</span>
        </a>

        <nav className="nav-links" aria-label="Primary navigation">
          {NAV_LINKS.map((item) => (
            <a key={item.href} className="nav-link" href={item.href}>
              {item.label}
            </a>
          ))}
        </nav>

        <div className="nav-right">
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={onOpenDownload}
            aria-label={osCopy.downloadButtonLabel}
          >
            Download
          </button>

          <button
            ref={toggleBtnRef}
            type="button"
            className="mobile-menu-btn"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-drawer"
            onClick={() => setMobileOpen((prev) => !prev)}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              aria-hidden="true"
            >
              {mobileOpen ? (
                <>
                  <path d="M3.5 3.5L12.5 12.5" />
                  <path d="M12.5 3.5L3.5 12.5" />
                </>
              ) : (
                <>
                  <path d="M2.5 4.5H13.5" />
                  <path d="M2.5 8H13.5" />
                  <path d="M2.5 11.5H13.5" />
                </>
              )}
            </svg>
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div
          id="mobile-nav-drawer"
          ref={drawerRef}
          className="mobile-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="nav-link"
              onClick={() => setMobileOpen(false)}
            >
              {item.label}
            </a>
          ))}
          <button
            type="button"
            className="btn-primary"
            style={{ marginTop: 8 }}
            onClick={() => {
              setMobileOpen(false);
              onOpenDownload();
            }}
          >
            {osCopy.downloadButtonLabel}
          </button>
        </div>
      )}
    </header>
  );
}
