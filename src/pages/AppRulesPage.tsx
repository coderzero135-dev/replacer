import { useState } from "react";
import { useReplacerStore } from "../app/store";
import { AppRuleMode, isMacPlatform } from "../app/types";
import { PageIcon } from "../components/Icons";
import { Segmented } from "../components/Segmented";
import { SettingsRow, SettingsSection } from "../components/SettingsGroup";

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
    summary: "Full macros & autocorrect",
    winApps: ["outlook.exe", "thunderbird.exe"],
    macApps: ["com.apple.mail", "com.microsoft.Outlook"],
  },
  {
    id: "chat",
    label: "Chat",
    mode: "on",
    summary: "Fast macros & typo fixes",
    winApps: ["discord.exe", "slack.exe", "whatsapp.exe"],
    macApps: ["com.hnc.Discord", "com.tinyspeck.slackmacgap"],
  },
  {
    id: "code",
    label: "Code editors",
    mode: "suggest_only",
    summary: "Suggest only (no auto-edits)",
    winApps: ["code.exe", "windowsterminal.exe", "cursor.exe"],
    macApps: ["com.microsoft.VSCode", "com.apple.Terminal"],
  },
  {
    id: "games",
    label: "Games",
    mode: "off",
    summary: "Off (zero hook interference)",
    winApps: ["valorant-win64-shipping.exe", "cs2.exe", "steam.exe"],
    macApps: ["com.valvesoftware.steam"],
  },
];

export function AppRulesPage() {
  const rules = useReplacerStore((s) => s.appRules);
  const upsertAppRule = useReplacerStore((s) => s.upsertAppRule);
  const deleteAppRule = useReplacerStore((s) => s.deleteAppRule);
  const license = useReplacerStore((s) => s.license);
  const pushToast = useReplacerStore((s) => s.pushToast);

  const [appIdInput, setAppIdInput] = useState("");
  const [newMode, setNewMode] = useState<AppRuleMode>("suggest_only");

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
            Override expansion and autocorrect behavior per executable or bundle identifier.
          </p>
        </div>
        {!license.active && !license.trial_active && (
          <span className="badge tnum" title="Trial ended — activate Pro in Preferences">
            Trial ended
          </span>
        )}
      </header>

      <form className="inline-add-bar" onSubmit={(e) => void handleAdd(e)}>
        <input
          type="text"
          className="text-input mono"
          placeholder={
            isMacPlatform()
              ? "Bundle ID (e.g. com.apple.Terminal, com.microsoft.VSCode)"
              : "Process name (e.g. code.exe, windowsterminal.exe)"
          }
          value={appIdInput}
          onChange={(e) => setAppIdInput(e.target.value)}
        />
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
        <button type="submit" className="btn primary">
          Add rule
        </button>
      </form>

      <SettingsSection caption="Quick per-app profiles">
        <div
          className="settings-row"
          style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}
        >
          {PROFILE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="btn"
              title={preset.summary}
              onClick={() => void applyProfilePreset(preset)}
            >
              {preset.label} · {preset.summary}
            </button>
          ))}
        </div>
      </SettingsSection>

      <SettingsSection caption="Configured application rules">
        {rules.length === 0 ? (
          <div className="settings-row" style={{ color: "var(--muted)" }}>
            No per-app rules configured yet. All non-password fields default to On.
          </div>
        ) : (
          rules.map((rule) => (
            <SettingsRow
              key={rule.id}
              icon={<PageIcon page="app_rules" />}
              title={rule.app_id}
              description={
                rule.mode === "off"
                  ? "Disabled: keystrokes pass untouched and suggestions stay hidden."
                  : rule.mode === "suggest_only"
                    ? "Suggest only: shows caret pill suggestions without modifying text."
                    : "Active: macros, autocorrect, and suggestions enabled."
              }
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
                    className="btn danger"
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
          ))
        )}
      </SettingsSection>
    </div>
  );
}
