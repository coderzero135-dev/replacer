import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { PRICING_TIERS, PricingTier } from "../data/siteData";

interface PricingSectionProps {
  externalAction: "download" | "pro" | null;
  onClearExternalAction: () => void;
}

const DOWNLOAD_BASE =
  "https://github.com/coderzero135-dev/replacer-downloads/releases/latest/download";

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
  externalAction,
  onClearExternalAction,
}: PricingSectionProps) {
  const [osTab, setOsTab] = useState<"windows" | "macos">("windows");
  const [modalTier, setModalTier] = useState<PricingTier | null>(null);
  const [buyerEmail, setBuyerEmail] = useState("");
  const [actionMsg, setActionMsg] = useState("");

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
  }

  function handleReserveOrDownload(e: React.FormEvent) {
    e.preventDefault();
    if (!openModalTier) return;
    if (openModalTier.id === "free") {
      const targetName =
        osTab === "windows"
          ? "Replacer_0.1.6_x64-setup.exe"
          : "Replacer_0.1.6_universal.dmg";
      const downloadUrl = `${DOWNLOAD_BASE}/${targetName}`;
      window.open(downloadUrl, "_blank", "noopener,noreferrer");
      setActionMsg(`Starting download: ${targetName}`);
      return;
    }
    if (!buyerEmail.includes("@")) {
      setActionMsg("Enter a valid email address for offline license key delivery.");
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
      setActionMsg(`Opening checkout for ${buyerEmail}...`);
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

  return (
    <section id="pricing" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">Pricing</div>
            <h2 className="section-title">14-day free trial. Then $10/yr or $25 once.</h2>
          </div>

          <div className="faq-tabs" role="group" aria-label="Target operating system">
            <button
              type="button"
              className="faq-tab-btn"
              aria-pressed={osTab === "windows"}
              onClick={() => setOsTab("windows")}
            >
              Windows 11
            </button>
            <button
              type="button"
              className="faq-tab-btn"
              aria-pressed={osTab === "macos"}
              onClick={() => setOsTab("macos")}
            >
              macOS 13+
            </button>
          </div>
        </div>

        <div className="pricing-grid">
          {PRICING_TIERS.map((tier, idx) => (
            <motion.article
              key={tier.id}
              className={`surface-card price-card interactive-card ${tier.highlighted ? "is-highlighted" : ""}`}
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.36, delay: idx * 0.05, ease: [0.32, 0.72, 0, 1] }}
            >
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <span className="hud-tag">{tier.badge}</span>
                  <span className="kbd-chip">
                    {osTab === "windows" ? "NSIS / MSI" : "Universal DMG"}
                  </span>
                </div>
                <h3 className="display" style={{ margin: "12px 0 0", fontSize: 18 }}>
                  {tier.name}
                </h3>
                <div className="price-amount tnum">{tier.price}</div>
                <div className="price-cadence">{tier.cadence}</div>
                <p style={{ margin: "12px 0 0", fontSize: 14, color: "var(--muted)" }}>
                  {tier.description}
                </p>
              </div>

              <ul className="price-features">
                {tier.features.map((feat) => (
                  <li key={feat}>
                    <span className="price-check">+</span>
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                className={tier.highlighted ? "btn-white" : "btn-ghost"}
                style={{ width: "100%" }}
                onClick={() => {
                  setActionMsg("");
                  setModalTier(tier);
                }}
              >
                {tier.cta}
              </button>
            </motion.article>
          ))}
        </div>

        <div className="maker-note">
          <div style={{ maxWidth: 660 }}>
              <strong style={{ display: "block", fontSize: 15, marginBottom: 4 }}>
              Why Replacer isn&apos;t $20/month — a note from nips
            </strong>
            <span style={{ fontSize: 13.5, color: "var(--muted)" }}>
              I built Replacer because I got tired of paying $12–$30/month just to fix
              repeated typos in Discord, tickets, and email. Everything runs on your CPU, so it
              doesn&apos;t cost me server bills — choose $10/yr for updates or $25 once to own Pro forever.
            </span>
          </div>
          <a
            href="mailto:support@replacer.space"
            className="btn-ghost"
            style={{ height: 38, fontSize: 13 }}
          >
            Questions? support@replacer.space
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
              className="modal-card"
              role="dialog"
              aria-modal="true"
              aria-label={openModalTier.name}
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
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
                <span className="hud-tag">
                  {openModalTier.id === "free"
                    ? "14-DAY FREE TRIAL · FULL PRO · NO CARD"
                    : openModalTier.id === "yearly"
                    ? "1-YEAR UPDATE PASS · 30-DAY MONEY-BACK"
                    : "LIFETIME PRO LICENSE · 30-DAY MONEY-BACK"}
                </span>
                <button
                  type="button"
                  className="pg-chip-btn"
                  onClick={closeModal}
                  aria-label="Close modal"
                >
                  Close
                </button>
              </div>

              <h3 className="display" style={{ margin: "14px 0 6px", fontSize: 20 }}>
                {openModalTier.name} — {openModalTier.price}
              </h3>
              <p style={{ margin: 0, color: "var(--muted)", fontSize: 14 }}>
                {openModalTier.id === "free"
                  ? "Autocorrect, macros, caret pill, and Word Guard 100% offline with zero sign-up."
                  : "Verified 100% offline via Ed25519 RPL1 license keys (Preferences -> Offline license). Includes a 30-day money-back guarantee."}
              </p>

              <div className="hero-card-code" style={{ marginTop: 16 }}>
                {osTab === "windows" ? (
                  <>
                    <div>Installer (NSIS): Replacer_0.1.6_x64-setup.exe</div>
                    <div>Enterprise MSI: Replacer_0.1.6_x64_en-US.msi</div>
                    <div style={{ marginTop: 6, fontSize: 11.5, color: "var(--muted)" }}>
                      Includes WebView2 bootstrapper · No admin or C++ redistributable needed. If
                      SmartScreen asks: More info &rarr; Run anyway.{" "}
                      <a
                        href={`${DOWNLOAD_BASE}/SHA256SUMS-x86_64-pc-windows-msvc.txt`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: "var(--accent)", textDecoration: "underline" }}
                      >
                        SHA-256
                      </a>
                    </div>
                  </>
                ) : (
                  <>
                    <div>Apple Silicon &amp; Intel: Replacer_0.1.6_universal.dmg</div>
                    <div>Guided Onboarding: Accessibility + Input Monitoring check</div>
                    <div style={{ marginTop: 6, fontSize: 11.5, color: "var(--muted)" }}>
                      Drag Replacer to Applications · First open: Privacy &amp; Security &rarr; Open
                      Anyway.{" "}
                      <a
                        href={`${DOWNLOAD_BASE}/SHA256SUMS-universal-apple-darwin.txt`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: "var(--accent)", textDecoration: "underline" }}
                      >
                        SHA-256
                      </a>
                    </div>
                  </>
                )}
              </div>

              <form onSubmit={handleReserveOrDownload} style={{ marginTop: 16 }}>
                {openModalTier.id !== "free" && (
                  <label style={{ display: "grid", gap: 6, marginBottom: 14 }}>
                    <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                      LICENSE DELIVERY EMAIL
                    </span>
                    <input
                      type="email"
                      placeholder="you@domain.com"
                      value={buyerEmail}
                      onChange={(e) => setBuyerEmail(e.target.value)}
                      style={{
                        height: 42,
                        padding: "0 12px",
                        borderRadius: 9,
                        border: "1px solid var(--line-bright)",
                        background: "#0d0d10",
                        color: "#fff",
                      }}
                    />
                  </label>
                )}

                {actionMsg && (
                  <div
                    className="hero-card-code"
                    style={{
                      marginBottom: 14,
                      borderColor: "var(--accent)",
                      color: "var(--accent)",
                    }}
                  >
                    {actionMsg}
                  </div>
                )}

                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 10,
                    justifyContent: "space-between",
                  }}
                >
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    <button type="submit" className="btn-white">
                      {openModalTier.id === "free"
                        ? `Download ${osTab === "windows" ? "Windows (.exe)" : "macOS (.dmg)"}`
                        : `Continue to ${openModalTier.price} Checkout`}
                    </button>
                    {openModalTier.id === "free" && osTab === "windows" && (
                      <a
                        className="btn-ghost"
                        href={`${DOWNLOAD_BASE}/Replacer_0.1.6_x64_en-US.msi`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Enterprise .msi
                      </a>
                    )}
                  </div>
                  <button type="button" className="btn-ghost" onClick={closeModal}>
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
