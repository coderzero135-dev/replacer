import { useEffect } from "react";
import { useReplacerStore } from "../app/store";
import { PageIcon } from "../components/Icons";
import { SettingsRow, SettingsSection } from "../components/SettingsGroup";

export function DiagnosticsPage() {
  const diagnostics = useReplacerStore((s) => s.diagnostics);
  const fixes = useReplacerStore((s) => s.fixes);
  const refreshOverviewAndDiagnostics = useReplacerStore(
    (s) => s.refreshOverviewAndDiagnostics
  );
  const deleteFix = useReplacerStore((s) => s.deleteFix);
  const clearHistory = useReplacerStore((s) => s.clearHistory);
  const pushToast = useReplacerStore((s) => s.pushToast);

  useEffect(() => {
    void refreshOverviewAndDiagnostics();
  }, [refreshOverviewAndDiagnostics]);

  return (
    <div className="page active">
      <header className="page-header">
        <div>
          <h1 className="page-title">Diagnostics</h1>
          <p className="page-subtitle">
            Local SQLite paths, privacy state, and fix history. Clear history runs DELETE + VACUUM.
          </p>
        </div>
        <button
          type="button"
          className="btn danger"
          onClick={() =>
            void clearHistory().then(() =>
              pushToast({ message: "Fix history deleted and database compacted (VACUUM)." })
            )
          }
        >
          Clear history
        </button>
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

      <SettingsSection caption={`Recent fix history (${fixes.length})`}>
        {fixes.length === 0 ? (
          <div className="settings-row" style={{ color: "var(--muted)" }}>
            No recorded fixes in history.
          </div>
        ) : (
          fixes.map((fix) => (
            <SettingsRow
              key={fix.id}
              title={fix.result}
              description={
                fix.typed
                  ? `From "${fix.typed}" · ${new Date(fix.ts * 1000).toLocaleString()}`
                  : `Typed text omitted · ${new Date(fix.ts * 1000).toLocaleString()}`
              }
              control={
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="badge">{fix.kind}</span>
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
          ))
        )}
      </SettingsSection>
    </div>
  );
}
