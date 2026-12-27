import { useEffect, useState } from "react";

import { ClientOs, getOsCopy } from "../data/platform";

interface PortalLicensePayload {
  v: 1;
  id: string;
  email: string;
  tier: "pro" | "team";
  seats: number;
  issued_at: string;
  updates_until: string | null;
}

interface PortalDevice {
  id: string;
  label: string;
  activatedAt: string;
}

interface PortalBackupMeta {
  updatedAt: string;
  macroCount: number;
  wordGuardCount: number;
  appRuleCount: number;
}

interface PortalAccount {
  email: string;
  createdAt: string;
  hasLicenseKey: boolean;
  licensePayload: PortalLicensePayload | null;
  devices: PortalDevice[];
  passkeyCount?: number;
  recoveryCodesRemaining?: number;
  backupMeta: PortalBackupMeta | null;
}

export function PortalSection({ os = "windows" }: { os?: ClientOs } = {}) {
  const osCopy = getOsCopy(os);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [account, setAccount] = useState<PortalAccount | null>(null);

  const [authTab, setAuthTab] = useState<"email" | "key" | "recover">("email");
  const [recoverMode, setRecoverMode] = useState<"code" | "license">("code");
  const [recoverCodeInput, setRecoverCodeInput] = useState("");
  const [recoverPaymentIdInput, setRecoverPaymentIdInput] = useState("");
  const [recoverNewPassword, setRecoverNewPassword] = useState("");
  const [generatedCodes, setGeneratedCodes] = useState<string[] | null>(null);
  const [isRegister, setIsRegister] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [showLicenseKey, setShowLicenseKey] = useState(false);
  const [revealedLicenseKey, setRevealedLicenseKey] = useState<string | null>(null);
  const [deviceLabel, setDeviceLabel] = useState("");
  const [attachKeyInput, setAttachKeyInput] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadSession() {
      try {
        const res = await fetch("/api/portal", { credentials: "same-origin" });
        if (res.ok) {
          const data = await res.json();
          if (active && data.authenticated && data.account) {
            setAccount(data.account);
          }
        }
      } catch {
        // Ignore offline static preview errors
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadSession();
    return () => {
      active = false;
    };
  }, []);

  async function postPortal(body: Record<string, unknown>) {
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch("/api/portal", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error ?? "Request could not be completed.");
        return null;
      }
      if ("account" in data) {
        setAccount(data.account ?? null);
      }
      return data;
    } catch {
      setErrorMsg("Unable to reach the replacer.space portal API.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    const action = isRegister ? "register" : "login";
    const data = await postPortal({ action, email: emailInput, password: passwordInput, privacyAccepted: true, privacyVersion: "2026-12-15" });
    if (data?.ok) {
      setStatusMsg(isRegister ? "Account created and signed in." : "Signed in to your vault.");
      setPasswordInput("");
    }
  }

  async function handleKeyLogin(e: React.FormEvent) {
    e.preventDefault();
    const data = await postPortal({ action: "login_with_key", licenseKey: keyInput, privacyAccepted: true, privacyVersion: "2026-12-15" });
    if (data?.ok) {
      setRevealedLicenseKey(null);
      setShowLicenseKey(false);
      setStatusMsg("License verified and portal opened.");
      setKeyInput("");
    }
  }

  async function handleAttachKey(e: React.FormEvent) {
    e.preventDefault();
    const data = await postPortal({ action: "attach_key", licenseKey: attachKeyInput });
    if (data?.ok) {
      setRevealedLicenseKey(attachKeyInput);
      setShowLicenseKey(true);
      setStatusMsg("Offline RPL1 key saved to your account.");
      setAttachKeyInput("");
    }
  }

  async function retrieveLicenseKey() {
    if (revealedLicenseKey) return revealedLicenseKey;
    const data = await postPortal({ action: "get_license_key" });
    if (typeof data?.licenseKey === "string") {
      setRevealedLicenseKey(data.licenseKey);
      return data.licenseKey;
    }
    return null;
  }

  async function handleBackupUpload(file?: File) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setErrorMsg("Backup file exceeds the 2 MB limit.");
      return;
    }
    const text = await file.text();
    const data = await postPortal({ action: "save_backup", backupJson: text });
    if (data?.ok) {
      setStatusMsg(`Saved backup (${file.name}) to your web vault.`);
    }
  }

  async function handleBackupDownload() {
    const data = await postPortal({ action: "download_backup" });
    if (!data?.backup) return;
    const blob = new Blob([JSON.stringify(data.backup, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const now = new Date();
    const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    a.download = `replacer-backup-${ymd}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg("Downloaded backup JSON. Import it in Replacer under Backup and import.");
  }

  async function handleAddDevice(e: React.FormEvent) {
    e.preventDefault();
    const data = await postPortal({ action: "register_device", label: deviceLabel });
    if (data?.ok) {
      setDeviceLabel("");
      setStatusMsg("Computer added to your seat list.");
    }
  }

  async function handleRemoveDevice(deviceId: string) {
    await postPortal({ action: "remove_device", deviceId });
  }

  async function handleLogout() {
    await postPortal({ action: "logout" });
    setAccount(null);
    setShowLicenseKey(false);
    setRevealedLicenseKey(null);
    setGeneratedCodes(null);
    setStatusMsg("Signed out.");
  }

  async function handleGenerateRecoveryCodes() {
    const data = await postPortal({ action: "generate_recovery_codes" });
    if (Array.isArray(data?.recoveryCodes)) {
      setGeneratedCodes(data.recoveryCodes);
      setStatusMsg("Generated 8 single-use recovery codes. Save them now — they are only shown once.");
    }
  }

  async function handleRecoverSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload =
      recoverMode === "code"
        ? {
            action: "recover_with_code",
            email: emailInput,
            recoveryCode: recoverCodeInput,
            newPassword: recoverNewPassword,
            privacyAccepted: true,
            privacyVersion: "2026-12-15",
          }
        : {
            action: "recover_with_license_and_payment",
            email: emailInput,
            licenseKey: keyInput,
            paymentId: recoverPaymentIdInput,
            newPassword: recoverNewPassword,
            privacyAccepted: true,
            privacyVersion: "2026-12-15",
          };
    const data = await postPortal(payload);
    if (data?.ok) {
      setRecoverCodeInput("");
      setRecoverPaymentIdInput("");
      setRecoverNewPassword("");
      setKeyInput("");
      setStatusMsg("Account recovered and signed in. Previous sessions were revoked.");
    }
  }

  const planLabel = account?.licensePayload
    ? account.licensePayload.updates_until
      ? `Pro Yearly · Updates until ${account.licensePayload.updates_until}`
      : account.licensePayload.tier === "team"
      ? `Team ${account.licensePayload.seats}-Pack · Lifetime`
      : "Pro Lifetime"
    : "14-day Free Trial";

  const privacyAcceptance = <label className="privacy-accept"><input type="checkbox" required checked={privacyAccepted} onChange={(e) => setPrivacyAccepted(e.target.checked)} /><span>I have read and accept the <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.</span></label>;

  return (
    <section id="portal" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">Account and config vault</div>
            <h2 className="section-title">
              Optional website portal, separate from the desktop app
            </h2>
          </div>
          {account ? (
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => void handleLogout()}
            >
              Sign out ({account.email})
            </button>
          ) : (
            <p className="section-sub">
              The cloud vault is an optional browser tool separate from the
              desktop app, used to view keys, track seats, and store JSON backups.
            </p>
          )}
        </div>

        {loading ? (
          <div className="surface-card portal-card" role="status" aria-live="polite" style={{ color: "var(--muted)" }}>
            Checking portal session…
          </div>
        ) : !account ? (
          <div className="portal-auth-wrap">
            <div className="surface-card portal-card">
              <div
                style={{ display: "flex", gap: 8, marginBottom: 18, flexWrap: "wrap" }}
                role="tablist"
                aria-label="Sign in method"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === "email"}
                  className="pg-chip-btn"
                  onClick={() => {
                    setAuthTab("email");
                    setErrorMsg("");
                  }}
                >
                  Email and password
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === "key"}
                  className="pg-chip-btn"
                  onClick={() => {
                    setAuthTab("key");
                    setErrorMsg("");
                  }}
                >
                  RPL1 license key
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === "recover"}
                  className="pg-chip-btn"
                  onClick={() => {
                    setAuthTab("recover");
                    setErrorMsg("");
                  }}
                >
                  Recover account
                </button>
              </div>

              {authTab === "email" ? (
                <form onSubmit={handleEmailSubmit} className="portal-form">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <h3 className="display" style={{ margin: 0, fontSize: 20 }}>
                      {isRegister ? "Create a portal vault" : "Sign in to your vault"}
                    </h3>
                    <button
                      type="button"
                      className="pg-chip-btn"
                      onClick={() => {
                        setIsRegister((v) => !v);
                        setErrorMsg("");
                      }}
                    >
                      {isRegister ? "Existing account" : "Create account"}
                    </button>
                  </div>

                  <label className="portal-field">
                    <span className="portal-label">Email</span>
                    <input
                      type="email"
                      required
                      placeholder="you@domain.com"
                      className="portal-input"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                    />
                  </label>

                  <label className="portal-field">
                    <span className="portal-label">Password (minimum 8 characters)</span>
                    <input
                      type="password"
                      required
                      minLength={8}
                      placeholder="Enter password"
                      className="portal-input"
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                    />
                  </label>

                  {privacyAcceptance}

                  <button type="submit" className="btn-primary btn-sm" disabled={busy}>
                    {busy ? "Working…" : isRegister ? "Create account" : "Sign in"}
                  </button>
                </form>
              ) : authTab === "key" ? (
                <form onSubmit={handleKeyLogin} className="portal-form">
                  <h3 className="display" style={{ margin: 0, fontSize: 20 }}>
                    Sign in with your offline RPL1 key
                  </h3>
                  <p style={{ margin: 0, fontSize: 14.5, color: "var(--muted)" }}>
                    Paste your Ed25519 license key (starts with{" "}
                    <code className="mono">RPL1.</code>) to inspect seats and saved
                    backups.
                  </p>
                  <label className="portal-field">
                    <span className="portal-label">Offline license key</span>
                    <input
                      type="text"
                      required
                      placeholder="RPL1...."
                      className="portal-input mono"
                      value={keyInput}
                      onChange={(e) => setKeyInput(e.target.value)}
                    />
                  </label>
                  {privacyAcceptance}
                  <button type="submit" className="btn-primary btn-sm" disabled={busy}>
                    {busy ? "Verifying…" : "Verify and sign in"}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleRecoverSubmit} className="portal-form">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <h3 className="display" style={{ margin: 0, fontSize: 20 }}>
                      Recover account access
                    </h3>
                    <button
                      type="button"
                      className="pg-chip-btn"
                      onClick={() => {
                        setRecoverMode((m) => (m === "code" ? "license" : "code"));
                        setErrorMsg("");
                      }}
                    >
                      {recoverMode === "code" ? "Use key + payment ID" : "Use recovery code"}
                    </button>
                  </div>
                  <label className="portal-field">
                    <span className="portal-label">Email</span>
                    <input
                      type="email"
                      required
                      placeholder="you@domain.com"
                      className="portal-input"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                    />
                  </label>
                  {recoverMode === "code" ? (
                    <label className="portal-field">
                      <span className="portal-label">Single-use recovery code</span>
                      <input
                        type="text"
                        required
                        placeholder="XXXX-XXXX-XXXX-XXXX"
                        className="portal-input mono"
                        value={recoverCodeInput}
                        onChange={(e) => setRecoverCodeInput(e.target.value)}
                      />
                    </label>
                  ) : (
                    <>
                      <label className="portal-field">
                        <span className="portal-label">Offline RPL1 license key</span>
                        <input
                          type="text"
                          required
                          placeholder="RPL1...."
                          className="portal-input mono"
                          value={keyInput}
                          onChange={(e) => setKeyInput(e.target.value)}
                        />
                      </label>
                      <label className="portal-field">
                        <span className="portal-label">Payment ID (from receipt)</span>
                        <input
                          type="text"
                          required
                          placeholder="pay_..."
                          className="portal-input mono"
                          value={recoverPaymentIdInput}
                          onChange={(e) => setRecoverPaymentIdInput(e.target.value)}
                        />
                      </label>
                    </>
                  )}
                  <label className="portal-field">
                    <span className="portal-label">New password (minimum 8 characters)</span>
                    <input
                      type="password"
                      required
                      minLength={8}
                      placeholder="Choose a new password"
                      className="portal-input"
                      value={recoverNewPassword}
                      onChange={(e) => setRecoverNewPassword(e.target.value)}
                    />
                  </label>
                  {privacyAcceptance}
                  <button type="submit" className="btn-primary btn-sm" disabled={busy}>
                    {busy ? "Recovering…" : "Reset password and sign in"}
                  </button>
                </form>
              )}

              {errorMsg && (
                <div className="portal-alert is-error" role="alert" style={{ marginTop: 14 }}>
                  {errorMsg}
                </div>
              )}
              {statusMsg && (
                <div className="portal-alert" role="status" style={{ marginTop: 14 }}>
                  {statusMsg}
                </div>
              )}
            </div>

            <div className="surface-card portal-card">
              <span className="badge-tag">How the portal connects</span>
              <h3 className="display" style={{ margin: "14px 0 10px", fontSize: 20 }}>
                Why sign in on the web instead of inside the app
              </h3>
              <ul className="price-features" style={{ marginTop: 10 }}>
                <li>
                  <span className="price-check" aria-hidden="true">
                    +
                  </span>
                  <span>Replacer makes no background requests; only the optional speech model downloads</span>
                </li>
                <li>
                  <span className="price-check" aria-hidden="true">
                    +
                  </span>
                  <span>
                    Send your key locally over{" "}
                    <code className="mono">replacer://activate</code>
                  </span>
                </li>
                <li>
                  <span className="price-check" aria-hidden="true">
                    +
                  </span>
                  <span>Store exported JSON backups when switching computers</span>
                </li>
                <li>
                  <span className="price-check" aria-hidden="true">
                    +
                  </span>
                  <span>Track up to 3 computers linked to your license</span>
                </li>
              </ul>
            </div>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 16 }}>
            {errorMsg && (
              <div className="portal-alert is-error" role="alert">
                {errorMsg}
              </div>
            )}
            {statusMsg && (
              <div className="portal-alert" role="status" aria-live="polite">
                {statusMsg}
              </div>
            )}

            <div className="portal-grid">
              <article className="surface-card portal-card">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <span className="badge-tag">Subscription</span>
                  <span className="kbd-chip tnum">
                    {account.devices.length} / {account.licensePayload?.seats ?? 1} seats
                  </span>
                </div>
                <h3 className="display" style={{ margin: "12px 0 4px", fontSize: 20 }}>
                  {planLabel}
                </h3>
                <p style={{ margin: "0 0 14px", fontSize: 14, color: "var(--muted)" }}>
                  Account: {account.email}
                </p>

                {account.hasLicenseKey ? (
                  <div style={{ display: "grid", gap: 10 }}>
                    <div className="code-block">
                      {showLicenseKey && revealedLicenseKey
                        ? revealedLicenseKey
                        : "RPL1 license key stored · reveal to view"}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        aria-pressed={showLicenseKey}
                        onClick={() => {
                          if (showLicenseKey) {
                            setShowLicenseKey(false);
                            setRevealedLicenseKey(null);
                          } else {
                            void retrieveLicenseKey().then((key) => {
                              if (key) setShowLicenseKey(true);
                            });
                          }
                        }}
                      >
                        {showLicenseKey ? "Hide key" : "Reveal key"}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={async () => {
                          const key = await retrieveLicenseKey();
                          if (!key) return;
                          await navigator.clipboard?.writeText(key);
                          setStatusMsg("Copied RPL1 license key to clipboard.");
                        }}
                      >
                        Copy key
                      </button>
                      {revealedLicenseKey && (
                        <a
                          className="btn-primary btn-sm"
                          href={`replacer://activate?key=${encodeURIComponent(revealedLicenseKey)}`}
                        >
                          Activate in Replacer
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleAttachKey} style={{ display: "grid", gap: 10 }}>
                    <label className="portal-field">
                      <span className="portal-label">Existing RPL1 key</span>
                      <input
                        type="text"
                        placeholder="Paste RPL1.... key"
                        className="portal-input mono"
                        value={attachKeyInput}
                        onChange={(e) => setAttachKeyInput(e.target.value)}
                      />
                    </label>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      <button type="submit" className="btn-primary btn-sm" disabled={busy}>
                        Attach license key
                      </button>
                      <a href="#pricing" className="btn-secondary btn-sm">
                        View plans ($10/yr or $25)
                      </a>
                    </div>
                  </form>
                )}
              </article>

              <article className="surface-card portal-card">
                <span className="badge-tag">Config backup</span>
                <h3 className="display" style={{ margin: "12px 0 4px", fontSize: 20 }}>
                  Macros, Word Guard, and Rules
                </h3>
                {account.backupMeta ? (
                  <p
                    style={{ margin: "0 0 14px", fontSize: 14, color: "var(--muted)" }}
                    className="tnum"
                  >
                    Last saved {account.backupMeta.updatedAt.slice(0, 10)} ·{" "}
                    {account.backupMeta.macroCount} macros ·{" "}
                    {account.backupMeta.wordGuardCount} guarded words ·{" "}
                    {account.backupMeta.appRuleCount} app rules
                  </p>
                ) : (
                  <p style={{ margin: "0 0 14px", fontSize: 14.5, color: "var(--muted)" }}>
                    No backup uploaded yet. Export JSON from Replacer under Backup
                    and import, then save it here for moving between machines.
                  </p>
                )}

                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <label className="btn-primary btn-sm" style={{ cursor: "pointer" }}>
                    Upload backup JSON
                    <input
                      type="file"
                      accept=".json,application/json"
                      className="sr-only"
                      onChange={(e) => void handleBackupUpload(e.target.files?.[0])}
                    />
                  </label>
                  {account.backupMeta && (
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => void handleBackupDownload()}
                    >
                      Download JSON
                    </button>
                  )}
                </div>
              </article>

              <article className="surface-card portal-card">
                <span className="badge-tag">Registered seats</span>
                <h3 className="display" style={{ margin: "12px 0 8px", fontSize: 20 }}>
                  Computers
                </h3>
                <ul className="portal-device-list">
                  {account.devices.length === 0 ? (
                    <li style={{ color: "var(--muted)", fontSize: 14 }}>
                      No computers tagged yet. Add a label below to keep track of
                      your installs.
                    </li>
                  ) : (
                    account.devices.map((dev) => (
                      <li key={dev.id} className="portal-device-row">
                        <div>
                          <div style={{ fontSize: 14.5, fontWeight: 500 }}>{dev.label}</div>
                          <div className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>
                            Added {dev.activatedAt}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="pg-chip-btn"
                          onClick={() => void handleRemoveDevice(dev.id)}
                        >
                          Remove
                        </button>
                      </li>
                    ))
                  )}
                </ul>

                <form
                  onSubmit={handleAddDevice}
                  style={{ display: "flex", gap: 8, marginTop: 14 }}
                >
                  <label htmlFor="portal-device-label" className="sr-only">
                    Computer label
                  </label>
                  <input
                    id="portal-device-label"
                    type="text"
                    placeholder={osCopy.devicePlaceholder}
                    className="portal-input"
                    value={deviceLabel}
                    onChange={(e) => setDeviceLabel(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="btn-secondary btn-sm"
                    style={{ height: 44, flexShrink: 0 }}
                    disabled={busy}
                  >
                    Add
                  </button>
                </form>
              </article>

              <article className="surface-card portal-card">
                <span className="badge-tag">Security &amp; recovery</span>
                <h3 className="display" style={{ margin: "12px 0 8px", fontSize: 20 }}>
                  Recovery codes &amp; passkeys
                </h3>
                <p style={{ margin: "0 0 12px", fontSize: 14, color: "var(--muted)" }}>
                  Recovery codes remaining:{" "}
                  <strong className="mono">{account.recoveryCodesRemaining ?? 0}</strong> ·
                  Passkeys enrolled:{" "}
                  <strong className="mono">{account.passkeyCount ?? 0}</strong>.
                </p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => void handleGenerateRecoveryCodes()}
                  >
                    Generate 8 recovery codes
                  </button>
                </div>
                {generatedCodes && (
                  <div
                    className="mono"
                    style={{
                      marginTop: 12,
                      padding: 12,
                      borderRadius: 10,
                      border: "1px solid var(--border)",
                      fontSize: 12.5,
                      display: "grid",
                      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                      gap: 6,
                    }}
                  >
                    {generatedCodes.map((code) => (
                      <span key={code}>{code}</span>
                    ))}
                  </div>
                )}
              </article>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
