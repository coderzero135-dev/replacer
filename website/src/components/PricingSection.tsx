import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { ClientOs } from "../data/platform";
import {
  APP_VERSION,
  DOWNLOAD_BASE,
  INSTALLER_FILENAMES,
  MICROSOFT_STORE_LIVE,
  MICROSOFT_STORE_URL,
  PRICING_TIERS,
  PricingTier,
} from "../data/siteData";
import { SpotlightCard } from "./SpotlightCard";

interface PricingSectionProps {
  os?: ClientOs;
  onOsChange?: (next: ClientOs) => void;
  externalAction: "download" | "pro" | null;
  onClearExternalAction: () => void;
}

const CHECKOUT_URLS: Record<"yearly" | "lifetime", string> = {
  yearly:
    import.meta.env.VITE_CHECKOUT_YEARLY_URL ??
    import.meta.env.VITE_CHECKOUT_PRO_URL ??
    "",
  lifetime:
    import.meta.env.VITE_CHECKOUT_LIFETIME_URL ??
    import.meta.env.VITE_CHECKOUT_TEAM_URL ??
    "",
};

export function PricingSection({
  os,
  onOsChange,
  externalAction,
  onClearExternalAction,
}: PricingSectionProps) {
  const [internalOsTab, setInternalOsTab] = useState<"windows" | "macos">(os ?? "windows");
  const osTab = os ?? internalOsTab;
  const setOsTab = (next: ClientOs) => {
    setInternalOsTab(next);
    onOsChange?.(next);
  };
  const [modalTier, setModalTier] = useState<PricingTier | null>(null);
  const [buyerEmail, setBuyerEmail] = useState("");
  const [actionMsg, setActionMsg] = useState("");
  const modalCardRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const openModalTier: PricingTier | null =
    modalTier ??
    (externalAction === "download"
      ? PRICING_TIERS[0]
      : externalAction === "pro"
      ? PRICING_TIERS[2]
      : null);

  function closeModal() {
    setModalTier(null);
    setActionMsg("");
    onClearExternalAction();
    previousFocusRef.current?.focus();
  }

  useEffect(() => {
    if (!openModalTier) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const card = modalCardRef.current;
    if (!card) return;

    const getFocusable = () =>
      Array.from(
        card.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );

    getFocusable()[0]?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeModal();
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
  }, [Boolean(openModalTier)]);

  function handleReserveOrDownload(e: React.FormEvent) {
    e.preventDefault();
    if (!openModalTier) return;
    if (openModalTier.id === "free") {
      const targetName =
        osTab === "windows"
          ? INSTALLER_FILENAMES.windowsExe
          : INSTALLER_FILENAMES.macosDmg;
      const downloadUrl = `${DOWNLOAD_BASE}/${targetName}`;
      window.open(downloadUrl, "_blank", "noopener,noreferrer");
      setActionMsg(`Starting download: ${targetName}`);
      return;
    }
    if (!buyerEmail.includes("@")) {
      setActionMsg("Enter a valid email address for license key delivery.");
      return;
    }
    const checkoutBase = CHECKOUT_URLS[openModalTier.id];
    if (checkoutBase) {
      const sep = checkoutBase.includes("?") ? "&" : "?";
      const isDodo = checkoutBase.includes("dodopayments.com");
      const query = isDodo
        ? `email=${encodeURIComponent(buyerEmail)}&redirect_url=${encodeURIComponent("https://replacer.space/#portal")}`
        : `checkout[email]=${encodeURIComponent(buyerEmail)}`;
      const url = `${checkoutBase}${sep}${query}`;
      window.open(url, "_blank", "noopener,noreferrer");
      setActionMsg(`Opening checkout for ${buyerEmail}.`);
      return;
    }
    const subject = encodeURIComponent(`Replacer ${openModalTier.name} License (${openModalTier.price})`);
    const body = encodeURIComponent(
      `Hi nips,\n\nI'd like to purchase ${openModalTier.name} (${openModalTier.price}) for:\nEmail: ${buyerEmail}\nOS: ${osTab}\n`
    );
    window.location.href = `mailto:support@replacer.space?subject=${subject}&body=${body}`;
    setActionMsg(
      `Prepared license request for ${buyerEmail} via support@replacer.space.`
    );
  }

  const activeInstaller =
    osTab === "windows" ? INSTALLER_FILENAMES.windowsExe : INSTALLER_FILENAMES.macosDmg;
  const activeChecksum =
    osTab === "windows" ? INSTALLER_FILENAMES.windowsSums : INSTALLER_FILENAMES.macosSums;

  return (
    <section id="pricing" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">Pricing and downloads</div>
            <h2 className="section-title">
              14-day full trial, then $10/year or $25 once
            </h2>
          </div>

          <div
            className="os-segmented"
            role="group"
            aria-label="Target operating system"
          >
            <button
              type="button"
              className="pg-chip-btn"
              aria-pressed={osTab === "windows"}
              onClick={() => setOsTab("windows")}
            >
              Windows 11
            </button>
            <button
              type="button"
              className="pg-chip-btn"
              aria-pressed={osTab === "macos"}
              onClick={() => setOsTab("macos")}
            >
              macOS 13+
            </button>
          </div>
        </div>

        {(() => {
          const freeTier = PRICING_TIERS[0];
          const paidTiers = PRICING_TIERS.slice(1);
          return (
            <>
              <SpotlightCard className="trial-banner">
                <div className="trial-banner-copy">
                  <div className="trial-banner-head">
                    <span className="trial-banner-price tnum">{freeTier.price}</span>
                    <h3>{freeTier.name}</h3>
                    <span className="mono trial-banner-tag">No card · no account</span>
                  </div>
                  <p>{freeTier.description}</p>
                </div>
                <div className="trial-banner-action">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      setActionMsg("");
                      setModalTier(freeTier);
                    }}
                  >
                    {freeTier.cta}
                  </button>
                  <p className="price-footnote">
                    Direct installer ·{" "}
                    <a
                      href={`${DOWNLOAD_BASE}/${activeChecksum}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: "var(--accent)", textDecoration: "underline" }}
                    >
                      SHA-256 checksums
                    </a>
                    {MICROSOFT_STORE_LIVE && osTab === "windows" && (
                      <>
                        {" "}·{" "}
                        <a
                          href={MICROSOFT_STORE_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: "var(--accent)", textDecoration: "underline" }}
                        >
                          Microsoft Store
                        </a>
                      </>
                    )}
                  </p>
                </div>
              </SpotlightCard>

              <div className="pricing-grid pricing-pro-grid">
                {paidTiers.map((tier) => (
                  <SpotlightCard
                    key={tier.id}
                    className={`price-card ${tier.highlighted ? "is-highlighted" : ""}`}
                  >
                    <div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <span className="mono" style={{ fontSize: 12, color: tier.highlighted ? "var(--accent)" : "var(--muted)" }}>
                          {tier.badge}
                        </span>
                        {tier.highlighted && (
                          <span className="badge-tag">Best value</span>
                        )}
                      </div>
                      <h3 className="display" style={{ margin: "14px 0 0", fontSize: 22 }}>
                        {tier.name}
                      </h3>
                      <div className="price-amount tnum">{tier.price}</div>
                      <div className="price-cadence">{tier.cadence}</div>
                      <p style={{ margin: "12px 0 0", fontSize: 15, color: "var(--muted)" }}>
                        {tier.description}
                      </p>
                    </div>

                    <ul className="price-features">
                      {tier.features.map((feat) => (
                        <li key={feat}>
                          <span className="price-check" aria-hidden="true">
                            +
                          </span>
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>

                    <div className="price-footer">
                      <button
                        type="button"
                        className={tier.highlighted ? "btn-primary" : "btn-secondary"}
                        style={{ width: "100%" }}
                        onClick={() => {
                          setActionMsg("");
                          setModalTier(tier);
                        }}
                      >
                        {tier.cta}
                      </button>
                      <p className="price-footnote">30-day full refund guarantee.</p>
                    </div>
                  </SpotlightCard>
                ))}
              </div>
            </>
          );
        })()}

        <details className="verify-box">
          <summary>
            Verify your download (v{APP_VERSION} · about 7 MB on Windows, 13 MB on Mac)
          </summary>
          <div style={{ marginTop: 14, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <a
                className="btn-secondary btn-sm"
                href={`${DOWNLOAD_BASE}/${INSTALLER_FILENAMES.windowsExe}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Download {INSTALLER_FILENAMES.windowsExe}
              </a>
              <a
                className="btn-secondary btn-sm"
                href={`${DOWNLOAD_BASE}/${INSTALLER_FILENAMES.windowsMsi}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Download {INSTALLER_FILENAMES.windowsMsi}
              </a>
              <a
                className="btn-secondary btn-sm"
                href={`${DOWNLOAD_BASE}/${INSTALLER_FILENAMES.macosDmg}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Download {INSTALLER_FILENAMES.macosDmg}
              </a>
              <a
                className="btn-secondary btn-sm"
                href={`${DOWNLOAD_BASE}/${INSTALLER_FILENAMES.windowsSums}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Windows SHA-256
              </a>
              <a
                className="btn-secondary btn-sm"
                href={`${DOWNLOAD_BASE}/${INSTALLER_FILENAMES.macosSums}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                macOS SHA-256
              </a>
            </div>
            <p style={{ margin: 0, fontSize: 14, color: "var(--muted)" }}>
              Download verification: always compare your installer&rsquo;s SHA-256 hash with the
              published checksum file above before running it. If Windows Defender SmartScreen or
              macOS Gatekeeper blocks or warns on a release, do not bypass the warning — email{" "}
              <a href="mailto:support@replacer.space" style={{ color: "var(--accent)", textDecoration: "underline" }}>
                support@replacer.space
              </a>{" "}
              with the file version and hash so we can investigate.
            </p>
            <div className="code-block">
              <div># Windows PowerShell checksum verification</div>
              <div>Get-FileHash .\Replacer_{APP_VERSION}_x64-setup.exe -Algorithm SHA256</div>
              <div style={{ marginTop: 8 }}># macOS Terminal checksum verification</div>
              <div>shasum -a 256 ~/Downloads/Replacer_{APP_VERSION}_universal.dmg</div>
            </div>
          </div>
        </details>

        <div className="maker-note">
          <div style={{ display: "flex", alignItems: "flex-start", gap: 16, maxWidth: 680 }}>
            <img
              src="/replacer-icon.png"
              alt="Replacer icon built by nips"
              width={44}
              height={44}
              loading="lazy"
              style={{ borderRadius: 10, border: "1px solid var(--line)", flexShrink: 0 }}
            />
            <div>
              <strong style={{ display: "block", fontSize: 16, marginBottom: 4, color: "var(--text)" }}>
                A short note from nips
              </strong>
              <span style={{ fontSize: 15, color: "var(--muted)" }}>
                I built Replacer because I wanted fast autocorrect and text shortcuts across every
                window without paying $20 every month or streaming keystrokes to someone else&rsquo;s
                server. Because everything runs on your computer, there are no server costs to pass
                on to you.
              </span>
            </div>
          </div>
          <a href="mailto:support@replacer.space" className="btn-secondary btn-sm">
            Email support@replacer.space
          </a>
          <a
            href="https://discord.gg/r82ksjDGQn"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary btn-sm"
          >
            Join Discord
          </a>
        </div>
      </div>

      <AnimatePresence>
        {openModalTier && (
          <motion.div
            className="modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeModal}
          >
            <motion.div
              ref={modalCardRef}
              className="modal-card"
              role="dialog"
              aria-modal="true"
              aria-label={openModalTier.name}
              initial={{ opacity: 0, scale: 0.98, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, y: 4 }}
              transition={{ duration: 0.18 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <span className="badge-tag">{openModalTier.badge}</span>
                <button
                  type="button"
                  className="pg-chip-btn"
                  onClick={closeModal}
                  aria-label="Close modal"
                >
                  Close
                </button>
              </div>

              <h3 className="display" style={{ margin: "14px 0 6px", fontSize: 22 }}>
                {openModalTier.name} — {openModalTier.price}
              </h3>
              <p style={{ margin: 0, color: "var(--muted)", fontSize: 15 }}>
                {openModalTier.id === "free"
                  ? "Every feature active for 14 days on Windows 11 or macOS 13+ with no card or account required."
                  : "Includes offline Ed25519 key delivery by email, up to 3 computers, and a 30-day full refund guarantee."}
              </p>

              <div className="code-block" style={{ marginTop: 16 }}>
                <div>
                  {osTab === "windows"
                    ? `Installer (NSIS): ${INSTALLER_FILENAMES.windowsExe}`
                    : `macOS Universal: ${INSTALLER_FILENAMES.macosDmg}`}
                </div>
                {osTab === "windows" && (
                  <div>Enterprise MSI: {INSTALLER_FILENAMES.windowsMsi}</div>
                )}
                <div style={{ marginTop: 6, fontSize: 12.5, color: "var(--muted)" }}>
                  {osTab === "windows"
                    ? "Includes WebView2 bootstrapper. Verify checksum before running. "
                    : "Drag to Applications. Verify checksum before opening. "}
                  <a
                    href={`${DOWNLOAD_BASE}/${activeChecksum}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: "var(--accent)", textDecoration: "underline" }}
                  >
                    SHA-256
                  </a>
                </div>
              </div>

              <form onSubmit={handleReserveOrDownload} style={{ marginTop: 16 }}>
                {openModalTier.id !== "free" && (
                  <label className="portal-field" style={{ marginBottom: 14 }}>
                    <span className="portal-label">License delivery email</span>
                    <input
                      type="email"
                      required
                      placeholder="you@domain.com"
                      value={buyerEmail}
                      onChange={(e) => setBuyerEmail(e.target.value)}
                      className="portal-input"
                    />
                  </label>
                )}

                {actionMsg && (
                  <div className="portal-alert" role="status" style={{ marginBottom: 14 }}>
                    {actionMsg}
                  </div>
                )}

                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 10,
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    <button type="submit" className="btn-primary btn-sm">
                      {openModalTier.id === "free"
                        ? `Download ${activeInstaller}`
                        : `Continue to ${openModalTier.price} checkout`}
                    </button>
                    {openModalTier.id === "free" && osTab === "windows" && (
                      <a
                        className="btn-secondary btn-sm"
                        href={`${DOWNLOAD_BASE}/${INSTALLER_FILENAMES.windowsMsi}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Download .msi
                      </a>
                    )}
                  </div>
                  <button type="button" className="btn-secondary btn-sm" onClick={closeModal}>
                    Cancel
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
