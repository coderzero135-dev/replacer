import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useState } from "react";
import { useReplacerStore } from "../app/store";
import { HoldToConfirmButton } from "../components/HoldToConfirmButton";
import { PageIcon } from "../components/Icons";
import { SettingsRow, SettingsSection } from "../components/SettingsGroup";

interface EffectiveProfile {
  app_id: string | null;
  strength: "conservative" | "balanced" | "bold";
  macro_groups: string[];
  grammar: boolean;
  pill: boolean;
  word_guard_enabled: boolean;
  source: string[];
}

export function DiagnosticsPage() {
  const diagnostics = useReplacerStore((s) => s.diagnostics);
  const fixes = useReplacerStore((s) => s.fixes);
  const refreshOverviewAndDiagnostics = useReplacerStore(
    (s) => s.refreshOverviewAndDiagnostics
  );
  const deleteFix = useReplacerStore((s) => s.deleteFix);
  const addWordGuard = useReplacerStore((s) => s.addWordGuard);
  const clearHistory = useReplacerStore((s) => s.clearHistory);
  const pushToast = useReplacerStore((s) => s.pushToast);

  const [selectedFixId, setSelectedFixId] = useState<number | null>(null);

  const [explainAppId, setExplainAppId] = useState("");
  const [effective, setEffective] = useState<EffectiveProfile | null>(null);
  const [explainError, setExplainError] = useState<string | null>(null);

  const runExplain = useCallback(async (rawAppId: string) => {
    setExplainError(null);
    const trimmed = rawAppId.trim();
    try {
      const result = await invoke<EffectiveProfile>("explain_app_override", {
        appId: trimmed.length > 0 ? trimmed : null,
      });
      setEffective(result);
    } catch (err) {
      setEffective(null);
      setExplainError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refreshOverviewAndDiagnostics();
    void runExplain("");
  }, [refreshOverviewAndDiagnostics, runExplain]);

  return (
    <div className="page active">
      <header className="page-header">
        <div>
          <h1 className="page-title">Diagnostics</h1>
          <p className="page-subtitle">
            Local SQLite paths, privacy state, and fix history. Clear history runs DELETE + VACUUM.
          </p>
        </div>
        <HoldToConfirmButton
          label="Hold to clear history"
          holdingLabel="Keep holding…"
          onConfirm={() =>
            void clearHistory().then(() =>
              pushToast({ message: "Fix history deleted and database compacted (VACUUM)." })
            )
          }
        />
      </header>

      <SettingsSection caption="Environment & database">
        <SettingsRow
          icon={<PageIcon page="diagnostics" />}
          title="SQLite database path"
          description={diagnostics?.storage.db_path ?? "Waiting for desktop shell"}
          control={
            <span className="badge mono tnum">
              v{diagnostics?.storage.schema_version ?? 1}
            </span>
          }
        />
        <SettingsRow
          title="Rolling log directory"
          description={diagnostics?.log_dir ?? "Local app_log_dir"}
          control={<span className="badge">{diagnostics?.os ?? "desktop"}</span>}
        />
        <SettingsRow
          title="Store typed text privacy flag"
          description="Typed triggers/misspellings are omitted (NULL) from SQLite when disabled."
          control={
            <span className={`badge ${diagnostics?.storage.store_typed_text ? "warn" : "accent"}`}>
              {diagnostics?.storage.store_typed_text ? "Recording typed text" : "Typed text omitted"}
            </span>
          }
        />
      </SettingsSection>

      <SettingsSection caption="Why didn't it fix that? (Effective profile trace)">
        <SettingsRow
          title="Inspect app profile"
          description="Leave blank to inspect the cached foreground app, or enter an executable name / bundle id."
          control={
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="text"
                className="input mono"
                style={{ width: 220, height: 30, fontSize: 12 }}
                placeholder="e.g. code.exe or com.apple.Notes"
                value={explainAppId}
                onChange={(e) => setExplainAppId(e.target.value)}
              />
              <button
                type="button"
                className="btn"
                style={{ height: 30, padding: "0 10px", fontSize: 12 }}
                onClick={() => void runExplain(explainAppId)}
              >
                Explain
              </button>
            </div>
          }
        />
        {explainError ? (
          <div className="settings-row" style={{ color: "var(--muted)" }}>
            {explainError}
          </div>
        ) : effective ? (
          <>
            <SettingsRow
              title="Resolved target"
              description={
                effective.app_id
                  ? `Resolved for "${effective.app_id}"`
                  : "No cached app key — resolved strictly to Global defaults."
              }
              control={
                <span className={`badge ${effective.word_guard_enabled ? "accent" : "warn"}`}>
                  {effective.word_guard_enabled ? "Word Guard enforced" : "Word Guard off"}
                </span>
              }
            />
            <SettingsRow
              title="Effective values"
              description={`Strength: ${effective.strength} · Grammar: ${
                effective.grammar ? "on" : "off"
              } · Caret pill: ${effective.pill ? "on" : "off"} · Macro groups: ${
                effective.macro_groups.length > 0 ? effective.macro_groups.join(", ") : "all (global)"
              }`}
              control={
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "flex-end" }}>
                  {effective.source.map((entry) => (
                    <span
                      key={entry}
                      className={`badge mono ${entry.endsWith(":override") ? "accent" : ""}`}
                    >
                      {entry}
                    </span>
                  ))}
                </div>
              }
            />
          </>
        ) : (
          <div className="settings-row" style={{ color: "var(--muted)" }}>
            Waiting for desktop shell to inspect the active profile.
          </div>
        )}
      </SettingsSection>

      <SettingsSection caption={`Recent fix history & typo report (${fixes.length})`}>
        {fixes.length === 0 ? (
          <div className="settings-row" style={{ color: "var(--muted)" }}>
            No recorded fixes in history.
          </div>
        ) : (
          fixes.map((fix) => {
            const expanded = selectedFixId === fix.id;
            const reason =
              fix.kind === "autocorrect"
                ? "Matched SymSpell dictionary / contraction rule above your aggressiveness threshold."
                : fix.kind === "casing"
                  ? "Applied capitalization rule (sentence start, standalone I, or Caps Lock inversion)."
                  : fix.kind === "punctuation"
                    ? "Applied punctuation spacing or double-space-to-period rule."
                    : fix.kind === "macro"
                      ? "Expanded a user-defined text shortcut trigger."
                      : "Inserted after you accepted a suggestion or grammar hint.";
            return (
              <div key={fix.id}>
                <SettingsRow
                  title={fix.result}
                  description={
                    fix.typed
                      ? `From "${fix.typed}" · ${new Date(fix.ts * 1000).toLocaleString()}`
                      : `Typed text omitted · ${new Date(fix.ts * 1000).toLocaleString()}`
                  }
                  control={
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span className="badge" title={reason}>
                        {fix.kind}
                      </span>
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 26, padding: "0 8px", fontSize: 12 }}
                        onClick={() => setSelectedFixId(expanded ? null : fix.id)}
                      >
                        {expanded ? "Hide" : "Why?"}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 26, padding: "0 8px", fontSize: 12 }}
                        onClick={() => void deleteFix(fix.id)}
                      >
                        Remove
                      </button>
                    </div>
                  }
                />
                {expanded && (
                  <div
                    className="settings-row"
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                      flexWrap: "wrap",
                      fontSize: 12.5,
                      color: "var(--muted)",
                    }}
                  >
                    <span>
                      <strong style={{ color: "var(--text)" }}>Why it fired:</strong> {reason}
                    </span>
                    {fix.typed && (fix.kind === "autocorrect" || fix.kind === "casing") && (
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 26, padding: "0 10px", fontSize: 12 }}
                        onClick={() => {
                          void addWordGuard(fix.typed ?? "").then(() =>
                            pushToast({
                              message: `Added "${fix.typed}" to Word Guard — it will never be changed again.`,
                            })
                          );
                        }}
                      >
                        Never change &ldquo;{fix.typed}&rdquo;
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </SettingsSection>
    </div>
  );
}
