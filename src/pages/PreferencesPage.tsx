import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invokeSafe, useReplacerStore } from "../app/store";
import { formatShortcut, isMacPlatform, PasteMode, ThemeMode, ThemePalette } from "../app/types";
import { HoldToConfirmButton } from "../components/HoldToConfirmButton";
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
  const [voiceModelInstalled, setVoiceModelInstalled] = useState(false);
  const [voiceModelProgress, setVoiceModelProgress] = useState<number | null>(null);
  const [voiceHealth, setVoiceHealth] = useState<{
    listening: boolean;
    model_installed: boolean;
    port: number;
  } | null>(null);

  async function checkVoiceHealth() {
    const status = await invokeSafe<{
      listening: boolean;
      model_installed: boolean;
      port: number;
    }>("voice_listener_status");
    if (status) {
      setVoiceHealth(status);
      setVoiceModelInstalled(status.model_installed);
      pushToast({
        message: status.listening
          ? status.model_installed
            ? `Voice listener ready on 127.0.0.1:${status.port}.`
            : `Listener active on 127.0.0.1:${status.port}, model not installed.`
          : `Listener unavailable on 127.0.0.1:${status.port}.`,
      });
    }
  }
  const [voiceModelCancelling, setVoiceModelCancelling] = useState(false);
  const [capturingVoiceKey, setCapturingVoiceKey] = useState(false);

  const defaultVoiceShortcut = isMacPlatform() ? "Ctrl+Option+V" : "Ctrl+Alt+V";

  useEffect(() => {
    if (!capturingVoiceKey) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setCapturingVoiceKey(false);
        return;
      }
      const lower = event.key.toLowerCase();
      if (["control", "alt", "shift", "meta", "os"].includes(lower)) {
        return;
      }
      const parts: string[] = [];
      if (event.ctrlKey) parts.push("Ctrl");
      if (event.altKey) parts.push(isMacPlatform() ? "Option" : "Alt");
      if (event.shiftKey) parts.push("Shift");
      if (event.metaKey) parts.push(isMacPlatform() ? "Cmd" : "Win");
      const keyLabel =
        event.key === " "
          ? "Space"
          : event.key.length === 1
          ? event.key.toUpperCase()
          : event.key;
      parts.push(keyLabel);
      const combo = parts.join("+");
      if (combo.toLowerCase() === settings.pause_shortcut.toLowerCase()) {
        pushToast({ message: "That shortcut is already used for Pause/Resume." });
        return;
      }
      setCapturingVoiceKey(false);
      void saveSettings({ ...settings, voice_shortcut: combo }).then(() =>
        pushToast({ message: `Push-to-record shortcut set to ${combo}.` })
      );
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [capturingVoiceKey, pushToast, saveSettings, settings]);

  useEffect(() => {
    void invokeSafe<boolean>("voice_model_installed").then((installed) => {
      if (installed !== null) setVoiceModelInstalled(installed);
    });
    let active = true;
    const unlisteners: Array<() => void> = [];
    void (async () => {
      const progressListener = await listen<number>("replacer://voice-model-progress", (event) => {
        if (!active) return;
        const progress = Math.max(0, Math.min(100, event.payload));
        setVoiceModelProgress(progress < 100 ? progress : null);
        if (progress === 100) {
          setVoiceModelInstalled(true);
          pushToast({ message: "Local voice model installed." });
        }
      });
      const errorListener = await listen<string>("replacer://voice-model-error", (event) => {
        if (!active) return;
        setVoiceModelProgress(null);
        setVoiceModelCancelling(false);
        pushToast({ message: event.payload || "Voice model download failed." });
      });
      const cancelledListener = await listen("replacer://voice-model-cancelled", () => {
        if (!active) return;
        setVoiceModelProgress(null);
        setVoiceModelCancelling(false);
        pushToast({ message: "Voice model download cancelled." });
      });
      if (active) unlisteners.push(progressListener, errorListener, cancelledListener);
      else {
        progressListener();
        errorListener();
        cancelledListener();
      }
    })();
    return () => {
      active = false;
      for (const unlisten of unlisteners) unlisten();
    };
  }, [pushToast]);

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

      <SettingsSection caption="Voice keyboard · Local speech">
        <SettingsRow
          title="Local speech model"
          description={
            voiceModelInstalled
              ? "Ready for on-device transcription (max 90s clip). Audio stays on localhost (127.0.0.1:47632), requires a per-launch token, and is never saved."
              : "Records up to 90 seconds and transcribes locally on this device. Install the English model once (77.7 MB); audio stays on localhost (127.0.0.1:47632) and is never saved."
          }
          control={
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {voiceModelInstalled ? (
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    void invokeSafe<void>("remove_voice_model").then(() => {
                      setVoiceModelInstalled(false);
                      setVoiceModelProgress(null);
                      pushToast({ message: "Local voice model removed." });
                    });
                  }}
                >
                  Remove model
                </button>
              ) : voiceModelProgress !== null ? (
                <>
                  <span className="badge tnum">Downloading {voiceModelProgress}%</span>
                  <button
                    type="button"
                    className="btn"
                    disabled={voiceModelCancelling}
                    onClick={() => {
                      setVoiceModelCancelling(true);
                      void invokeSafe<void>("cancel_voice_model_download").then((result) => {
                        if (result === null) setVoiceModelCancelling(false);
                      });
                    }}
                  >
                    {voiceModelCancelling ? "Cancelling…" : "Cancel"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setVoiceModelProgress(0);
                    void invokeSafe<void>("download_voice_model").then((result) => {
                      if (result === null) setVoiceModelProgress(null);
                    });
                  }}
                >
                  Download model · 77.7 MB
                </button>
              )}
            </div>
          }
        />
        <SettingsRow
          title="Push-to-record shortcut"
          description="Click Set shortcut, press your key combination (Escape to cancel). Saved locally in your settings."
          control={
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span className="kbd-chip">
                {capturingVoiceKey
                  ? "Press keys…"
                  : settings.voice_shortcut || defaultVoiceShortcut}
              </span>
              <button
                type="button"
                className={`btn${capturingVoiceKey ? " primary" : ""}`}
                onClick={() => setCapturingVoiceKey((v) => !v)}
              >
                {capturingVoiceKey ? "Cancel" : "Set shortcut"}
              </button>
              {settings.voice_shortcut !== defaultVoiceShortcut && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setCapturingVoiceKey(false);
                    void saveSettings({
                      ...settings,
                      voice_shortcut: defaultVoiceShortcut,
                    }).then(() =>
                      pushToast({
                        message: `Push-to-record shortcut reset to ${defaultVoiceShortcut}.`,
                      })
                    );
                  }}
                >
                  Reset
                </button>
              )}
            </div>
          }
        />
        <SettingsRow
          title="Microphone & listener status"
          description="Recording timer (up to 01:30) and cancel controls appear in the client while recording. Endpoint: 127.0.0.1:47632 (token-authenticated)."
          control={
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span className="badge tnum">
                {voiceHealth
                  ? voiceHealth.listening
                    ? voiceHealth.model_installed
                      ? "Ready"
                      : "Model missing"
                    : "Port unavailable"
                  : voiceModelInstalled
                    ? "Model ready"
                    : "Model not installed"}
              </span>
              <button
                type="button"
                className="btn"
                onClick={() => void checkVoiceHealth()}
              >
                Test listener
              </button>
            </div>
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
          description="Hold to confirm. Deletes all macros, Word Guard words, App Rules, settings, and fix history from this computer. Trial anchors stay stored separately so reinstalling doesn't restart the trial."
          control={
            <HoldToConfirmButton
              label="Hold to forget"
              holdingLabel="Keep holding…"
              onConfirm={() => {
                void forgetEverything();
                pushToast({ message: "Local data deleted." });
              }}
            />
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
