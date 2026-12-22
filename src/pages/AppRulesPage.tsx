import { useMemo, useState } from "react";
import { invokeSafe, useReplacerStore } from "../app/store";
import { AppRuleMode, isMacPlatform } from "../app/types";
import { Segmented } from "../components/Segmented";
import { SettingsRow, SettingsSection } from "../components/SettingsGroup";

interface RunningAppInfo {
  app_id: string;
  display_name: string;
  is_active: boolean;
}

const PROFILE_PRESETS: Array<{
  id: string;
  label: string;
  mode: AppRuleMode;
  summary: string;
  winApps: string[];
  macApps: string[];
}> = [
  {
    id: "email",
    label: "Email",
    mode: "on",
    summary: "full macros and autocorrect",
    winApps: ["outlook.exe", "thunderbird.exe"],
    macApps: ["com.apple.mail", "com.microsoft.Outlook"],
  },
  {
    id: "chat",
    label: "Chat",
    mode: "on",
    summary: "fast macros and typo fixes",
    winApps: ["discord.exe", "slack.exe", "whatsapp.exe"],
    macApps: ["com.hnc.Discord", "com.tinyspeck.slackmacgap"],
  },
  {
    id: "code",
    label: "Code editors",
    mode: "suggest_only",
    summary: "suggestions only, no auto-edits",
    winApps: ["code.exe", "windowsterminal.exe", "cursor.exe"],
    macApps: ["com.microsoft.VSCode", "com.apple.Terminal"],
  },
  {
    id: "games",
    label: "Games",
    mode: "off",
    summary: "Replacer stays out entirely",
    winApps: ["valorant-win64-shipping.exe", "cs2.exe", "steam.exe"],
    macApps: ["com.valvesoftware.steam"],
  },
];

function friendlyNameForAppId(appId: string, runningById: Map<string, RunningAppInfo>): string {
  const live = runningById.get(appId.toLowerCase());
  if (live) return live.display_name;
  const stem = appId.replace(/\.exe$/i, "").split(".").pop() ?? appId;
  if (!stem) return appId;
  return stem.charAt(0).toUpperCase() + stem.slice(1);
}

function describeMode(mode: AppRuleMode): string {
  if (mode === "off") return "Keystrokes pass untouched and suggestions stay hidden.";
  if (mode === "suggest_only") return "Suggestions appear. Nothing is changed automatically.";
  return "Macros, autocorrect, and suggestions run here.";
}

export function AppRulesPage() {
  const rules = useReplacerStore((s) => s.appRules);
  const upsertAppRule = useReplacerStore((s) => s.upsertAppRule);
  const deleteAppRule = useReplacerStore((s) => s.deleteAppRule);
  const license = useReplacerStore((s) => s.license);
  const pushToast = useReplacerStore((s) => s.pushToast);

  const [appIdInput, setAppIdInput] = useState("");
  const [newMode, setNewMode] = useState<AppRuleMode>("suggest_only");
  const [runningApps, setRunningApps] = useState<RunningAppInfo[]>([]);
  const [showScanner, setShowScanner] = useState(false);
  const [scanning, setScanning] = useState(false);

  const runningById = useMemo(() => {
    const map = new Map<string, RunningAppInfo>();
    for (const app of runningApps) {
      map.set(app.app_id.toLowerCase(), app);
    }
    return map;
  }, [runningApps]);

  const configuredIds = useMemo(
    () => new Set(rules.map((r) => r.app_id.toLowerCase())),
    [rules]
  );

  async function scanRunningApps() {
    setScanning(true);
    setShowScanner(true);
    try {
      const list = await invokeSafe<RunningAppInfo[]>("list_running_apps");
      if (list) {
        setRunningApps(list);
      }
    } finally {
      setScanning(false);
    }
  }

  async function useForegroundApp() {
    const active = await invokeSafe<string | null>("get_active_app");
    if (active) {
      setAppIdInput(active);
      pushToast({ message: `Detected app in front: ${active}` });
    } else {
      pushToast({ message: "No foreground app detected yet — try Scan running apps." });
    }
  }

  async function applyProfilePreset(preset: (typeof PROFILE_PRESETS)[number]) {
    const targets = isMacPlatform() ? preset.macApps : preset.winApps;
    let added = 0;
    for (const appId of targets) {
      const saved = await upsertAppRule(appId, preset.mode);
      if (saved) added++;
    }
    pushToast({
      message: `Applied ${preset.label} profile (${added} app rule${added === 1 ? "" : "s"}).`,
    });
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const clean = appIdInput.trim();
    if (!clean) return;
    const saved = await upsertAppRule(clean, newMode);
    if (saved) {
      setAppIdInput("");
      pushToast({ message: `Saved rule for ${saved.app_id}` });
    }
  }

  return (
    <div className="page active">
      <header className="page-header">
        <div>
          <h1 className="page-title">App rules</h1>
          <p className="page-subtitle">
            Choose how Replacer behaves in each app. Rules apply to the app in front of you.
          </p>
        </div>
        {!license.active && !license.trial_active && (
          <span className="badge tnum" title="Trial ended — activate Pro in Preferences">
            Trial ended
          </span>
        )}
      </header>

      <SettingsSection caption="Add a rule">
        <form
          className="settings-row"
          onSubmit={(e) => void handleAdd(e)}
          style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "stretch" }}
        >
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input
              type="text"
              className="text-input mono"
              style={{ flex: "1 1 240px", minWidth: 200 }}
              placeholder={
                isMacPlatform()
                  ? "Bundle ID, e.g. com.microsoft.VSCode"
                  : "Process name, e.g. code.exe"
              }
              value={appIdInput}
              onChange={(e) => setAppIdInput(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              onClick={() => void useForegroundApp()}
            >
              Use app in front
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void scanRunningApps()}
            >
              {scanning ? "Scanning…" : "Scan running apps"}
            </button>
            <button type="submit" className="btn primary">
              Add rule
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 12.5, color: "var(--muted)" }}>New rule default:</span>
            <Segmented<AppRuleMode>
              id="new-app-rule-mode"
              ariaLabel="New app rule mode"
              value={newMode}
              options={[
                { value: "on", label: "On" },
                { value: "suggest_only", label: "Suggest only" },
                { value: "off", label: "Off" },
              ]}
              onChange={setNewMode}
            />
          </div>
        </form>

        {showScanner && (
          <div
            className="settings-row"
            style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "stretch" }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--muted)" }}>
                Running apps ({runningApps.length})
              </span>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 26, padding: "0 8px", fontSize: 12 }}
                  onClick={() => void scanRunningApps()}
                >
                  Refresh
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 26, padding: "0 8px", fontSize: 12 }}
                  onClick={() => setShowScanner(false)}
                >
                  Hide
                </button>
              </div>
            </div>
            {runningApps.length === 0 ? (
              <div style={{ fontSize: 13, color: "var(--muted)" }}>
                {scanning
                  ? "Scanning visible desktop windows…"
                  : "No visible apps returned. Click Refresh or type a process name above."}
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
                  gap: 8,
                }}
              >
                {runningApps.map((app) => {
                  const alreadyAdded = configuredIds.has(app.app_id.toLowerCase());
                  return (
                    <div
                      key={app.app_id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        padding: "8px 10px",
                        borderRadius: 10,
                        border: "1px solid var(--border)",
                        background: "var(--surface)",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            fontSize: 13,
                            fontWeight: 600,
                          }}
                        >
                          <span
                            aria-hidden="true"
                            style={{
                              width: 7,
                              height: 7,
                              borderRadius: "50%",
                              flexShrink: 0,
                              background: app.is_active ? "var(--accent)" : "var(--border)",
                            }}
                          />
                          <span
                            style={{
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {app.display_name}
                          </span>
                        </div>
                        <div
                          className="mono"
                          style={{
                            fontSize: 11.5,
                            color: "var(--muted)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {app.app_id}
                        </div>
                      </div>
                      {alreadyAdded ? (
                        <span className="badge" style={{ flexShrink: 0 }}>
                          Added
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn"
                          style={{ height: 26, padding: "0 10px", fontSize: 12, flexShrink: 0 }}
                          onClick={() =>
                            void upsertAppRule(app.app_id, newMode).then((saved) => {
                              if (saved) pushToast({ message: `Added rule for ${saved.app_id}` });
                            })
                          }
                        >
                          + Add
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </SettingsSection>

      <SettingsSection caption="Quick profiles">
        <div
          className="settings-row"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
            gap: 10,
          }}
        >
          {PROFILE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="btn"
              style={{ justifyContent: "flex-start", height: 38, padding: "0 12px" }}
              title={preset.summary}
              onClick={() => void applyProfilePreset(preset)}
            >
              <strong>{preset.label}</strong>
              <span style={{ color: "var(--muted)", fontWeight: 400 }}>· {preset.summary}</span>
            </button>
          ))}
        </div>
      </SettingsSection>

      <SettingsSection caption="Configured rules">
        {rules.length === 0 ? (
          <div className="settings-row" style={{ color: "var(--muted)" }}>
            No per-app rules configured yet. All non-password fields default to On.
          </div>
        ) : (
          rules.map((rule) => {
            const liveInfo = runningById.get(rule.app_id.toLowerCase());
            const isRunning = Boolean(liveInfo);
            const friendly = friendlyNameForAppId(rule.app_id, runningById);
            return (
              <SettingsRow
                key={rule.id}
                icon={
                  <span
                    aria-hidden="true"
                    title={
                      liveInfo?.is_active
                        ? "Currently in front"
                        : isRunning
                          ? "Currently running"
                          : "Not detected running"
                    }
                    style={{
                      display: "inline-block",
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      background: isRunning ? "var(--accent)" : "var(--border)",
                    }}
                  />
                }
                title={friendly}
                description={`${rule.app_id} — ${describeMode(rule.mode)}`}
                control={
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Segmented<AppRuleMode>
                      id={`app-rule-${rule.id}`}
                      ariaLabel={`Mode for ${rule.app_id}`}
                      value={rule.mode}
                      options={[
                        { value: "on", label: "On" },
                        { value: "suggest_only", label: "Suggest only" },
                        { value: "off", label: "Off" },
                      ]}
                      onChange={(mode) => void upsertAppRule(rule.app_id, mode)}
                    />
                    <button
                      type="button"
                      className="btn"
                      style={{ color: "var(--muted)" }}
                      onClick={() =>
                        void deleteAppRule(rule.id).then(() =>
                          pushToast({ message: `Removed rule for ${rule.app_id}` })
                        )
                      }
                    >
                      Remove
                    </button>
                  </div>
                }
              />
            );
          })
        )}
      </SettingsSection>
    </div>
  );
}
