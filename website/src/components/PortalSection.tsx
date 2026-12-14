import { useEffect, useState } from "react";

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
  licenseKey: string | null;
  licensePayload: PortalLicensePayload | null;
  devices: PortalDevice[];
  backupMeta: PortalBackupMeta | null;
}

export function PortalSection() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [account, setAccount] = useState<PortalAccount | null>(null);

  const [authTab, setAuthTab] = useState<"email" | "key">("email");
  const [isRegister, setIsRegister] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [deviceLabel, setDeviceLabel] = useState("");
  const [attachKeyInput, setAttachKeyInput] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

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
        // Ignore offline/local static preview errors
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
        setErrorMsg(data?.error ?? "Request failed.");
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
    const data = await postPortal({
      action: isRegister ? "register" : "login",
      email: emailInput,
      password: passwordInput,
    });
    if (data?.authenticated) {
      setPasswordInput("");
      setStatusMsg(isRegister ? "Account created and signed in." : "Signed in to your vault.");
    }
  }

  async function handleKeyLogin(e: React.FormEvent) {
    e.preventDefault();
    const data = await postPortal({
      action: "login_with_key",
      licenseKey: keyInput,
    });
    if (data?.authenticated) {
      setKeyInput("");
      setStatusMsg("Verified RPL1 key offline signature and opened your account.");
    }
  }

  async function handleAttachKey(e: React.FormEvent) {
    e.preventDefault();
    if (!attachKeyInput.trim()) return;
    const data = await postPortal({
      action: "attach_key",
      licenseKey: attachKeyInput,
    });
    if (data?.ok) {
      setAttachKeyInput("");
      setStatusMsg("License attached cleanly to your account.");
    }
  }

  async function handleBackupUpload(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    const data = await postPortal({
      action: "save_backup",
      backupJson: text,
    });
    if (data?.ok) {
      setStatusMsg(`Saved cloud backup (${file.name}) safely to private vault.`);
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
    a.download = `replacer-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg("Downloaded your backup JSON. Import it in Replacer -> Backup and import.");
  }

  async function handleAddDevice(e: React.FormEvent) {
    e.preventDefault();
    const data = await postPortal({ action: "register_device", label: deviceLabel });
    if (data?.ok) {
      setDeviceLabel("");
      setStatusMsg("Device registered to your seat list.");
    }
  }

  async function handleRemoveDevice(deviceId: string) {
    await postPortal({ action: "remove_device", deviceId });
  }

  async function handleLogout() {
    await postPortal({ action: "logout" });
    setAccount(null);
    setStatusMsg("Signed out.");
  }

  const planLabel = account?.licensePayload
    ? account.licensePayload.updates_until
      ? `Pro Yearly · Updates until ${account.licensePayload.updates_until}`
      : account.licensePayload.tier === "team"
      ? `Team ${account.licensePayload.seats}-Pack · Lifetime`
      : "Pro Lifetime"
    : "14-day Free Trial";

  return (
    <section id="portal" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">Account &amp; Config Vault</div>
            <h2 className="section-title">
              Track your subscription &amp; configs without giving the app network access.
            </h2>
          </div>
          {account && (
            <button type="button" className="btn-ghost" onClick={() => void handleLogout()}>
              Sign out ({account.email})
            </button>
          )}
        </div>

        {loading ? (
          <div className="surface-card" style={{ padding: 28, color: "var(--muted)" }}>
            Checking portal session…
          </div>
        ) : !account ? (
          <div className="portal-auth-wrap">
            <div className="surface-card portal-card">
              <div className="faq-tabs" role="tablist" aria-label="Sign in method" style={{ marginBottom: 18 }}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === "email"}
                  className="faq-tab-btn"
                  aria-pressed={authTab === "email"}
                  onClick={() => {
                    setAuthTab("email");
                    setErrorMsg("");
                  }}
                >
                  Email &amp; Password
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === "key"}
                  className="faq-tab-btn"
                  aria-pressed={authTab === "key"}
                  onClick={() => {
                    setAuthTab("key");
                    setErrorMsg("");
                  }}
                >
                  RPL1 License Key
                </button>
              </div>

              {authTab === "email" ? (
                <form onSubmit={handleEmailSubmit} className="portal-form">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <h3 className="display" style={{ margin: 0, fontSize: 19 }}>
                      {isRegister ? "Create your Replacer vault" : "Sign in to your vault"}
                    </h3>
                    <button
                      type="button"
                      className="pg-chip-btn"
                      onClick={() => {
                        setIsRegister((v) => !v);
                        setErrorMsg("");
                      }}
                    >
                      {isRegister ? "Have an account? Sign in" : "New user? Create account"}
                    </button>
                  </div>

                  <label className="portal-field">
                    <span className="mono portal-label">EMAIL</span>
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
                    <span className="mono portal-label">PASSWORD (MIN 8 CHARS)</span>
                    <input
                      type="password"
                      required
                      minLength={8}
                      placeholder="••••••••"
                      className="portal-input"
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                    />
                  </label>

                  <button type="submit" className="btn-white" disabled={busy}>
                    {busy ? "Working…" : isRegister ? "Create Account" : "Sign in"}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleKeyLogin} className="portal-form">
                  <h3 className="display" style={{ margin: 0, fontSize: 19 }}>
                    Instant Pro sign-in with your RPL1 key
                  </h3>
                  <p style={{ margin: 0, fontSize: 13.5, color: "var(--muted)" }}>
                    Paste your Ed25519 key (starts with <code>RPL1.</code>) to open your license
                    seats and encrypted cloud backup slot immediately.
                  </p>
                  <label className="portal-field">
                    <span className="mono portal-label">OFFLINE LICENSE KEY</span>
                    <input
                      type="text"
                      required
                      placeholder="RPL1...."
                      className="portal-input mono"
                      value={keyInput}
                      onChange={(e) => setKeyInput(e.target.value)}
                    />
                  </label>
                  <button type="submit" className="btn-white" disabled={busy}>
                    {busy ? "Verifying…" : "Verify & Sign in"}
                  </button>
                </form>
              )}

              {errorMsg && <div className="portal-alert is-error">{errorMsg}</div>}
              {statusMsg && <div className="portal-alert">{statusMsg}</div>}
            </div>

            <div className="surface-card portal-card">
              <span className="hud-tag">ZERO-NETWORK DESKTOP GUARANTEE</span>
              <h3 className="display" style={{ margin: "12px 0 8px", fontSize: 19 }}>
                Why sign in on replacer.space instead of inside the app?
              </h3>
              <ul className="price-features" style={{ marginTop: 12 }}>
                <li>
                  <span className="price-check">+</span>
                  <span>Replacer.exe stays 100% offline — zero HTTP crates, zero telemetry</span>
                </li>
                <li>
                  <span className="price-check">+</span>
                  <span>One-click replacer:// activation straight from this dashboard</span>
                </li>
                <li>
                  <span className="price-check">+</span>
                  <span>Store your macros, Word Guard, and App Rules JSON in a private vault</span>
                </li>
                <li>
                  <span className="price-check">+</span>
                  <span>Track which 3 computers are using your Pro Yearly or Lifetime key</span>
                </li>
              </ul>
            </div>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 16 }}>
            {errorMsg && <div className="portal-alert is-error">{errorMsg}</div>}
            {statusMsg && <div className="portal-alert">{statusMsg}</div>}

            <div className="portal-grid">
              <article className="surface-card portal-card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <span className="hud-tag">SUBSCRIPTION</span>
                  <span className="kbd-chip tnum">
                    {account.devices.length} / {account.licensePayload?.seats ?? 1} seats
                  </span>
                </div>
                <h3 className="display" style={{ margin: "12px 0 4px", fontSize: 19 }}>
                  {planLabel}
                </h3>
                <p style={{ margin: "0 0 14px", fontSize: 13.5, color: "var(--muted)" }}>
                  Account: {account.email}
                </p>

                {account.licenseKey ? (
                  <div style={{ display: "grid", gap: 10 }}>
                    <div className="hero-card-code" style={{ wordBreak: "break-all" }}>
                      {account.licenseKey.slice(0, 26)}…{account.licenseKey.slice(-10)}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      <a
                        className="btn-white"
                        style={{ height: 38, fontSize: 13 }}
                        href={`replacer://activate?key=${encodeURIComponent(account.licenseKey)}`}
                      >
                        Activate in Replacer
                      </a>
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ height: 38, fontSize: 13 }}
                        onClick={() => {
                          void navigator.clipboard?.writeText(account.licenseKey ?? "");
                          setStatusMsg("Copied RPL1 license key to clipboard.");
                        }}
                      >
                        Copy key
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleAttachKey} style={{ display: "grid", gap: 10 }}>
                    <input
                      type="text"
                      placeholder="Paste existing RPL1.... key"
                      className="portal-input mono"
                      value={attachKeyInput}
                      onChange={(e) => setAttachKeyInput(e.target.value)}
                    />
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      <button type="submit" className="btn-white" style={{ height: 38, fontSize: 13 }} disabled={busy}>
                        Attach License Key
                      </button>
                      <a href="#pricing" className="btn-ghost" style={{ height: 38, fontSize: 13 }}>
                        Upgrade — $10/yr or $25
                      </a>
                    </div>
                  </form>
                )}
              </article>

              <article className="surface-card portal-card">
                <span className="hud-tag">CLOUD CONFIG VAULT</span>
                <h3 className="display" style={{ margin: "12px 0 4px", fontSize: 19 }}>
                  Macros, Word Guard &amp; Settings
                </h3>
                {account.backupMeta ? (
                  <p style={{ margin: "0 0 14px", fontSize: 13.5, color: "var(--muted)" }} className="tnum">
                    Last synced {account.backupMeta.updatedAt.slice(0, 10)} ·{" "}
                    {account.backupMeta.macroCount} macros · {account.backupMeta.wordGuardCount} guarded words ·{" "}
                    {account.backupMeta.appRuleCount} app rules
                  </p>
                ) : (
                  <p style={{ margin: "0 0 14px", fontSize: 13.5, color: "var(--muted)" }}>
                    Export JSON from Replacer &rarr; Backup and import, then store it here to move
                    setups between Windows and macOS anytime.
                  </p>
                )}

                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <label className="btn-white" style={{ height: 38, fontSize: 13, cursor: "pointer" }}>
                    Upload Backup JSON
                    <input
                      type="file"
                      accept=".json,application/json"
                      style={{ display: "none" }}
                      onChange={(e) => void handleBackupUpload(e.target.files?.[0])}
                    />
                  </label>
                  {account.backupMeta && (
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ height: 38, fontSize: 13 }}
                      onClick={() => void handleBackupDownload()}
                    >
                      Download JSON
                    </button>
                  )}
                </div>
              </article>

              <article className="surface-card portal-card">
                <span className="hud-tag">DEVICES</span>
                <h3 className="display" style={{ margin: "12px 0 8px", fontSize: 19 }}>
                  Registered Computers
                </h3>
                <ul className="portal-device-list">
                  {account.devices.length === 0 ? (
                    <li style={{ color: "var(--muted)", fontSize: 13 }}>
                      No computers tagged yet. Add labels below to track your installs.
                    </li>
                  ) : (
                    account.devices.map((dev) => (
                      <li key={dev.id} className="portal-device-row">
                        <div>
                          <div style={{ fontSize: 13.5, fontWeight: 500 }}>{dev.label}</div>
                          <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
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

                <form onSubmit={handleAddDevice} style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  <input
                    type="text"
                    placeholder="e.g. Main Windows PC"
                    className="portal-input"
                    value={deviceLabel}
                    onChange={(e) => setDeviceLabel(e.target.value)}
                  />
                  <button type="submit" className="btn-ghost" style={{ height: 40, flexShrink: 0 }} disabled={busy}>
                    Add
                  </button>
                </form>
              </article>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
