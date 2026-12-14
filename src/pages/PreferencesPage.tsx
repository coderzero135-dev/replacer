import { useState } from "react";
import { invokeSafe, useReplacerStore } from "../app/store";
import { formatShortcut, PasteMode, ThemeMode, ThemePalette } from "../app/types";
import { PageIcon } from "../components/Icons";
import { Segmented } from "../components/Segmented";
import { SettingsRow, SettingsSection } from "../components/SettingsGroup";
import { Switch } from "../components/Switch";

const PALETTES: Array<{ id: ThemePalette; label: string; color: string }> = [
  { id: "emerald", label: "Emerald", color: "#10b981" },
  { id: "midnight", label: "Midnight", color: "#6366f1" },
  { id: "ember", label: "Ember", color: "#f97316" },
];

export function PreferencesPage() {
  const settings = useReplacerStore((s) => s.settings);
  const saveSettings = useReplacerStore((s) => s.saveSettings);
  const setPalette = useReplacerStore((s) => s.setPalette);
  const setThemeMode = useReplacerStore((s) => s.setThemeMode);
  const togglePaused = useReplacerStore((s) => s.togglePaused);
  const license = useReplacerStore((s) => s.license);
  const activateLicense = useReplacerStore((s) => s.activateLicense);
  const deactivateLicense = useReplacerStore((s) => s.deactivateLicense);
  const forgetEverything = useReplacerStore((s) => s.forgetEverything);
  const pushToast = useReplacerStore((s) => s.pushToast);

  const [licenseInput, setLicenseInput] = useState("");
  const [licenseError, setLicenseError] = useState<string | null>(null);

  async function handleActivate() {
    if (!licenseInput.trim()) {
      setLicenseError("Enter a license key first");
      return;
    }
    setLicenseError(null);
    const res = await activateLicense(licenseInput);
    if (res.ok) {
      setLicenseInput("");
      pushToast({ message: "Autocorrect, snippets, and predictions are back on. No restart needed." });
    } else {
      const msg = res.error ?? "That key isn't valid. Check for typos and try again.";
      setLicenseError(msg);
    }
  }

  async function handleCheckUpdates() {
    const opened = await invokeSafe<string>("open_updates_page");
    if (opened) {
      pushToast({ message: "Opened releases page in your default browser." });
    } else {
      window.open("https://replacer.space/#pricing?current=0.1.7", "_blank", "noopener");
    }
  }

  async function handleOpenPortal() {
    const opened = await invokeSafe<string>("open_portal_page");
    if (opened) {
      pushToast({ message: "Opened Replacer account portal in your browser." });
    } else {
      window.open("https://replacer.space/#portal", "_blank", "noopener");
    }
  }

  return (
    <div className="page active">
      <header className="page-header">
        <div>
          <h1 className="page-title">Preferences</h1>
          <p className="page-subtitle">
            Color palettes, OS appearance matching, privacy storage rules, and global shortcut.
          </p>
        </div>
      </header>

      <SettingsSection caption="Theme & appearance">
        <SettingsRow
          icon={<PageIcon page="preferences" />}
          title="Color palette"
          description="Applies across window backdrop, accent controls, and caret pill."
          control={
            <div className="swatch-grid" role="group" aria-label="Color palette">
              {PALETTES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="swatch-btn"
                  aria-pressed={settings.palette === p.id}
                  onClick={() => void setPalette(p.id)}
                >
                  <span
                    className="swatch-dot"
                    style={{ background: p.color }}
                    aria-hidden="true"
                  />
                  <span>
                    {p.label}
                    {!license.active && !license.trial_active && p.id !== "emerald" ? " · Pro" : ""}
                  </span>
                </button>
              ))}
            </div>
          }
        />
        <SettingsRow
          title="Appearance mode"
          description="Follows your system Dark/Light mode by default."
          control={
            <Segmented<ThemeMode>
              id="pref-theme-mode"
              ariaLabel="Appearance mode"
              value={settings.theme_mode}
              options={[
                { value: "system", label: "System" },
                { value: "dark", label: "Dark" },
                { value: "light", label: "Light" },
              ]}
              onChange={(mode) => void setThemeMode(mode)}
            />
          }
        />
      </SettingsSection>

      <SettingsSection caption="Privacy & background service">
        <SettingsRow
          title="Store original typed text in fix history"
          description="Off by default. Password fields and secure input are always ignored."
          control={
            <Switch
              label="Store original typed text in fix history"
              checked={settings.store_typed_text}
              onChange={(store_typed_text) =>
                void saveSettings({ ...settings, store_typed_text })
              }
            />
          }
        />
        <SettingsRow
          title="Launch Replacer on sign-in"
          description="Starts background engine cleanly in the tray / menu bar at login."
          control={
            <Switch
              label="Launch Replacer on sign-in"
              checked={settings.launch_at_login}
              onChange={(launch_at_login) =>
                void saveSettings({ ...settings, launch_at_login })
              }
            />
          }
        />
        <SettingsRow
          title="Macro delivery mode"
          description="Auto uses collective clipboard paste for multi-line or long macros and keystrokes for short ones."
          control={
            <Segmented<PasteMode>
              id="pref-paste-mode"
              ariaLabel="Macro delivery mode"
              value={settings.engine.paste_mode ?? "auto"}
              options={[
                { value: "auto", label: "Auto" },
                { value: "collective_paste", label: "Collective paste" },
                { value: "keystroke", label: "Line-by-line" },
              ]}
              onChange={(paste_mode) =>
                void saveSettings({
                  ...settings,
                  engine: { ...settings.engine, paste_mode },
                })
              }
            />
          }
        />
        <SettingsRow
          title="Global pause shortcut"
          description="Handled directly inside the low-level input hook layer (AltGr-safe)."
          control={
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className="kbd-chip">{formatShortcut("pause")}</span>
              <button type="button" className="btn" onClick={() => void togglePaused()}>
                {settings.paused ? "Resume" : "Pause"}
              </button>
            </div>
          }
        />
        <SettingsRow
          title="First-run tutorial"
          description="Walk through autocorrect, macros, starter packs, languages, and privacy shortcuts."
          control={
            <button
              type="button"
              className="btn"
              onClick={() => void saveSettings({ ...settings, onboarding_completed: false })}
            >
              Replay tutorial
            </button>
          }
        />
      </SettingsSection>

      <SettingsSection caption="Offline license (Ed25519 · zero network)">
        <SettingsRow
          title={
            license.active
              ? license.tier === "team"
                ? `Team ${license.seats}-Pack`
                : "Pro License"
              : license.trial_active
              ? `Trial: ${license.trial_days_remaining} day${
                  license.trial_days_remaining === 1 ? "" : "s"
                } left`
              : license.tampered
              ? "System date looks incorrect"
              : "Your 14-day trial has ended"
          }
          description={
            license.active
              ? `${license.email ?? "Licensed"} · ${
                  license.updates_until
                    ? `Updates through ${license.updates_until}`
                    : "Lifetime updates"
                } (Build ${license.build_date})`
              : license.trial_active
              ? "Replacer keeps a small trial record separate from your data so reinstalling doesn't restart the trial."
              : license.tampered
              ? "Set your clock to the correct date and time to continue your trial."
              : "Autocorrect, snippets, and predictions are paused. Your data is safe and nothing was deleted."
          }
          control={
            <span
              className={`badge ${license.active || license.trial_active ? "accent" : ""}`}
            >
              {license.active
                ? "Active"
                : license.trial_active
                ? `${license.trial_days_remaining}d left`
                : license.tampered
                ? "Check clock"
                : "Expired"}
            </span>
          }
        />
        <SettingsRow
          title={license.active ? "Manage license key" : "Activate Pro / Team key"}
          description="Paste an RPL1 offline license key. Clock rollbacks cannot alter build-date checks."
          control={
            license.active ? (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  void deactivateLicense();
                  pushToast({ message: "License removed from this device." });
                }}
              >
                Deactivate
              </button>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <input
                    type="text"
                    className="text-input mono"
                    aria-label="Offline license key"
                    placeholder="RPL1-..."
                    value={licenseInput}
                    onChange={(e) => {
                      setLicenseInput(e.target.value);
                      if (licenseError) setLicenseError(null);
                    }}
                    style={{ width: 220 }}
                  />
                  <button type="button" className="btn primary" onClick={() => void handleActivate()}>
                    Activate
                  </button>
                </div>
                {licenseError && (
                  <div role="alert" style={{ fontSize: 12, color: "#f87171" }}>
                    {licenseError}
                  </div>
                )}
              </div>
            )
          }
        />
        <SettingsRow
          title="Forget everything"
          description="Delete all macros, Word Guard words, App Rules, settings, and fix history from this computer."
          control={
            <button
              type="button"
              className="btn"
              onClick={() => {
                void forgetEverything();
                pushToast({ message: "Local data deleted." });
              }}
            >
              Forget everything
            </button>
          }
        />
        <SettingsRow
          title="Check for updates & account portal"
          description={`Running v0.1.7 (Build ${license.build_date}). Opens replacer.space in your browser with zero background network calls.`}
          control={
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {!license.active && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => void handleCheckUpdates()}
                >
                  Get Pro — from $10/yr
                </button>
              )}
              <button type="button" className="btn" onClick={() => void handleOpenPortal()}>
                Account &amp; cloud vault
              </button>
              <button type="button" className="btn" onClick={() => void handleCheckUpdates()}>
                Releases
              </button>
            </div>
          }
        />
      </SettingsSection>
    </div>
  );
}
