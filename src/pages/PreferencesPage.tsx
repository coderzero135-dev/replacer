import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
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

  const [aiStatus, setAiStatus] = useState<{
    sidecar_running: boolean;
    sidecar_port: number;
    llama_server_found: boolean;
    installed_model_ids: string[];
    download_running: boolean;
  } | null>(null);
  const [aiCatalog, setAiCatalog] = useState<
    Array<{
      id: string;
      display_name: string;
      license: string;
      approx_size_mb: number;
      sha256: string | null;
    }>
  >([]);
  const [aiSampleText, setAiSampleText] = useState("");
  const [aiStyle, setAiStyle] = useState<"clear" | "concise" | "formal" | "friendly">("clear");
  const [aiPreview, setAiPreview] = useState<{
    original: string;
    rewritten: string;
    diff: Array<{ kind: "same" | "removed" | "added"; text: string }>;
  } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  async function refreshAiStatus() {
    const [status, catalog] = await Promise.all([
      invokeSafe<{
        sidecar_running: boolean;
        sidecar_port: number;
        llama_server_found: boolean;
        installed_model_ids: string[];
        download_running: boolean;
      }>("ai_rewrite_status"),
      invokeSafe<
        Array<{
          id: string;
          display_name: string;
          license: string;
          approx_size_mb: number;
          sha256: string | null;
        }>
      >("ai_model_catalog"),
    ]);
    if (status) setAiStatus(status);
    if (catalog) setAiCatalog(catalog);
  }

  async function runAiPreview() {
    setAiError(null);
    setAiPreview(null);
    const modelId = aiStatus?.installed_model_ids[0] ?? aiCatalog[0]?.id;
    if (!modelId) {
      setAiError("No local AI model installed yet.");
      return;
    }
    const result = await invokeSafe<{
      original: string;
      rewritten: string;
      diff: Array<{ kind: "same" | "removed" | "added"; text: string }>;
    }>("ai_rewrite_preview", {
      modelId,
      text: aiSampleText,
      style: aiStyle,
    });
    if (result) {
      setAiPreview(result);
    } else {
      setAiError("AI preview unavailable (ensure llama-server and a verified model are installed).");
    }
  }

  useEffect(() => {
    void refreshAiStatus();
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

      <SettingsSection caption="Voice keyboard · Vencord">
        <SettingsRow
          title="Local speech model"
          description={
            voiceModelInstalled
              ? "Ready for on-device transcription (max 90s clip). Audio stays on localhost (127.0.0.1:47632), requires a per-launch token, and is never saved."
              : "The Vencord chat-bar mic records up to 90 seconds and transcribes on this device. Install the English model once (77.7 MB); audio is sent only to Replacer over localhost and is not saved."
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

      <SettingsSection caption="Optional local AI rewrite (isolated llama.cpp sidecar)">
        <SettingsRow
          title="Isolated worker status"
          description={
            aiStatus
              ? `127.0.0.1:${aiStatus.sidecar_port} · llama-server: ${
                  aiStatus.llama_server_found ? "found" : "not found on PATH"
                } · Installed models: ${aiStatus.installed_model_ids.length}`
              : "Runs in a separate llama-server subprocess so a crash or OOM cannot interrupt typing."
          }
          control={
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className={`badge ${aiStatus?.sidecar_running ? "accent" : ""}`}>
                {aiStatus?.sidecar_running ? "Running" : "Stopped"}
              </span>
              <button type="button" className="btn" onClick={() => void refreshAiStatus()}>
                Check status
              </button>
            </div>
          }
        />
        {aiCatalog.map((model) => (
          <SettingsRow
            key={model.id}
            title={model.display_name}
            description={`${model.license} · ~${model.approx_size_mb} MB · ${
              model.sha256 ? "SHA-256 pinned" : "Awaiting 8 GB benchmark & SHA-256 pin"
            }`}
            control={
              <span className="badge mono">
                {aiStatus?.installed_model_ids.includes(model.id) ? "Installed" : "Locked"}
              </span>
            }
          />
        ))}
        <SettingsRow
          title="Preview rewrite diff"
          description="Select text, preview the word-level diff, and copy only if you accept."
          control={
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
              <select
                className="text-input"
                aria-label="Rewrite style"
                value={aiStyle}
                onChange={(e) =>
                  setAiStyle(e.target.value as "clear" | "concise" | "formal" | "friendly")
                }
              >
                <option value="clear">Clear</option>
                <option value="concise">Concise</option>
                <option value="formal">Formal</option>
                <option value="friendly">Friendly</option>
              </select>
              <input
                type="text"
                className="text-input"
                style={{ width: 220 }}
                placeholder="Paste text to preview…"
                value={aiSampleText}
                onChange={(e) => setAiSampleText(e.target.value)}
              />
              <button type="button" className="btn" onClick={() => void runAiPreview()}>
                Preview diff
              </button>
            </div>
          }
        />
        {aiError && (
          <div className="settings-row" style={{ color: "var(--muted)", fontSize: 12.5 }}>
            {aiError}
          </div>
        )}
        {aiPreview && (
          <div className="settings-row" style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
            <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>
              {aiPreview.diff.map((seg, idx) => (
                <span
                  key={`${seg.kind}-${idx}`}
                  style={
                    seg.kind === "removed"
                      ? { textDecoration: "line-through", opacity: 0.7, marginRight: 4 }
                      : seg.kind === "added"
                      ? { fontWeight: 600, color: "var(--accent)", marginRight: 4 }
                      : { marginRight: 4 }
                  }
                >
                  {seg.text}
                </span>
              ))}
            </div>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                void navigator.clipboard.writeText(aiPreview.rewritten);
                pushToast({ message: "Accepted rewrite copied to clipboard." });
              }}
            >
              Accept &amp; copy
            </button>
          </div>
        )}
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
          description="Delete all macros, Word Guard words, App Rules, settings, and fix history from this computer. Trial anchors stay stored separately so reinstalling doesn't restart the trial."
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
