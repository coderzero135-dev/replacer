import { useState } from "react";
import { useReplacerStore } from "../app/store";
import { AppRuleMode, isMacPlatform } from "../app/types";
import { PageIcon } from "../components/Icons";
import { Segmented } from "../components/Segmented";
import { SettingsRow, SettingsSection } from "../components/SettingsGroup";

export function AppRulesPage() {
  const rules = useReplacerStore((s) => s.appRules);
  const upsertAppRule = useReplacerStore((s) => s.upsertAppRule);
  const deleteAppRule = useReplacerStore((s) => s.deleteAppRule);
  const license = useReplacerStore((s) => s.license);
  const pushToast = useReplacerStore((s) => s.pushToast);

  const [appIdInput, setAppIdInput] = useState("");
  const [newMode, setNewMode] = useState<AppRuleMode>("suggest_only");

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
        {!license.active && (
          <span
            className={`badge tnum ${license.trial_active ? "accent" : ""}`}
            title={
              license.trial_active
                ? "Unlimited per-app rules unlocked during your 14-day free trial"
                : "14-day free trial ended — activate Pro in Preferences"
            }
          >
            {license.trial_active
              ? `Trial · ${license.trial_days_remaining}d left`
              : "Trial ended"}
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
