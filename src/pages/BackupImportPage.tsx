import { useState } from "react";
import { formatLocalDateYmd, invokeSafe, useReplacerStore } from "../app/store";
import { ImportReport } from "../app/types";
import { PageIcon } from "../components/Icons";
import { SettingsRow, SettingsSection } from "../components/SettingsGroup";
import { Switch } from "../components/Switch";

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

interface ImportPreview {
  valid: boolean;
  error?: string;
  macros: number;
  words: number;
  appRules: number;
  duplicateTriggers: string[];
  hasSettings: boolean;
}

function previewJsonBackup(raw: string): ImportPreview | null {
  if (!raw.trim()) return null;
  if (raw.length > MAX_IMPORT_BYTES) {
    return {
      valid: false,
      error: "File exceeds the 5 MiB import safety limit.",
      macros: 0,
      words: 0,
      appRules: 0,
      duplicateTriggers: [],
      hasSettings: false,
    };
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || parsed.format_version !== 1) {
      return {
        valid: false,
        error: "Unsupported or missing format_version (expected 1).",
        macros: 0,
        words: 0,
        appRules: 0,
        duplicateTriggers: [],
        hasSettings: false,
      };
    }
    const macros = Array.isArray(parsed.macros) ? parsed.macros : [];
    const words = Array.isArray(parsed.words) ? parsed.words : [];
    const appRules = Array.isArray(parsed.app_rules) ? parsed.app_rules : [];
    const seen = new Set<string>();
    const dupes = new Set<string>();
    for (const item of macros) {
      if (item && typeof item === "object" && typeof (item as { trigger?: unknown }).trigger === "string") {
        const t = (item as { trigger: string }).trigger.trim();
        if (t && seen.has(t)) dupes.add(t);
        if (t) seen.add(t);
      }
    }
    return {
      valid: true,
      macros: macros.length,
      words: words.length,
      appRules: appRules.length,
      duplicateTriggers: Array.from(dupes).slice(0, 10),
      hasSettings: Boolean(parsed.settings && typeof parsed.settings === "object"),
    };
  } catch {
    return {
      valid: false,
      error: "Invalid JSON syntax.",
      macros: 0,
      words: 0,
      appRules: 0,
      duplicateTriggers: [],
      hasSettings: false,
    };
  }
}

export function BackupImportPage() {
  const exportBackupJson = useReplacerStore((s) => s.exportBackupJson);
  const importBackupJson = useReplacerStore((s) => s.importBackupJson);
  const importEspansoYaml = useReplacerStore((s) => s.importEspansoYaml);
  const license = useReplacerStore((s) => s.license);
  const setActivePage = useReplacerStore((s) => s.setActivePage);
  const pushToast = useReplacerStore((s) => s.pushToast);

  const [exportedJson, setExportedJson] = useState("");
  const [importJsonText, setImportJsonText] = useState("");
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [espansoYamlText, setEspansoYamlText] = useState("");
  const [textExpanderRaw, setTextExpanderRaw] = useState("");
  const [lastReport, setLastReport] = useState<ImportReport | null>(null);
  const [rollbackSnapshot, setRollbackSnapshot] = useState<string | null>(null);
  const jsonPreview = previewJsonBackup(importJsonText);

  async function handleExport() {
    const json = await exportBackupJson();
    if (!json) {
      pushToast({ message: "Backup export requires desktop SQLite runtime." });
      return;
    }
    setExportedJson(json);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `replacer-backup-${formatLocalDateYmd()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ message: "Backup JSON downloaded." });
  }

  async function handleImportJson() {
    if (!importJsonText.trim()) return;
    const beforeSnapshot = await exportBackupJson();
    const report = await importBackupJson(importJsonText, replaceExisting);
    if (report) {
      if (beforeSnapshot) setRollbackSnapshot(beforeSnapshot);
      setLastReport(report);
      pushToast({
        message: `JSON import: ${report.imported} added, ${report.updated} updated`,
      });
    } else {
      pushToast({ message: "JSON import failed — check valid Replacer backup JSON." });
    }
  }

  async function handleImportTextExpander() {
    if (!textExpanderRaw.trim()) return;
    const report = await invokeSafe<ImportReport>("import_textexpander_cmd", {
      raw: textExpanderRaw,
    });
    if (report) {
      setLastReport(report);
      setTextExpanderRaw("");
      pushToast({
        message: `TextExpander import: ${report.imported} added, ${report.updated} updated, ${report.skipped} skipped`,
      });
    }
  }

  async function handleRollback() {
    if (!rollbackSnapshot) return;
    const report = await importBackupJson(rollbackSnapshot, true);
    if (report) {
      setRollbackSnapshot(null);
      setLastReport(report);
      pushToast({ message: "Rolled back to the snapshot taken before your last import." });
    } else {
      pushToast({ message: "Rollback failed — please try restoring your exported JSON manually." });
    }
  }

  async function handleImportEspanso() {
    if (!license.active && !license.trial_active) {
      pushToast({
        message: "Espanso YAML import is included with Replacer Pro ($10/yr or $25 lifetime).",
        actionLabel: "Activate",
        onAction: () => setActivePage("preferences"),
      });
      return;
    }
    if (!espansoYamlText.trim()) return;
    const beforeSnapshot = await exportBackupJson();
    const report = await importEspansoYaml(espansoYamlText);
    if (report) {
      if (beforeSnapshot) setRollbackSnapshot(beforeSnapshot);
      setLastReport(report);
      pushToast({
        message: `Espanso YAML: ${report.imported} added, ${report.updated} updated`,
      });
    } else {
      pushToast({ message: "Espanso YAML import failed — check YAML syntax." });
    }
  }

  function loadFileText(file: File | undefined, onText: (text: string) => void) {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      pushToast({ message: "Selected file exceeds the 5 MiB import safety limit." });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") onText(reader.result);
    };
    reader.readAsText(file);
  }

  return (
    <div className="page active">
      <header className="page-header">
        <div>
          <h1 className="page-title">Backup and import</h1>
          <p className="page-subtitle">
            Export complete Replacer JSON backups or import existing Espanso YAML match files offline.
          </p>
        </div>
      </header>

      {lastReport && (
        <div
          className="warn-banner"
          style={{
            marginBottom: 16,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            Imported: <strong className="tnum">{lastReport.imported}</strong> · Updated:{" "}
            <strong className="tnum">{lastReport.updated}</strong> · Skipped:{" "}
            <strong className="tnum">{lastReport.skipped}</strong>
            {lastReport.errors.length > 0 && ` · Notes: ${lastReport.errors.join("; ")}`}
          </div>
          {rollbackSnapshot && (
            <button type="button" className="btn" onClick={() => void handleRollback()}>
              Undo last import
            </button>
          )}
        </div>
      )}

      <SettingsSection caption="Replacer JSON backup">
        <SettingsRow
          icon={<PageIcon page="backup" />}
          title="Export settings, macros, Word Guard, and App Rules"
          description="Saves a portable JSON snapshot with zero network calls."
          control={
            <button type="button" className="btn primary" onClick={() => void handleExport()}>
              Export JSON
            </button>
          }
        />
        {exportedJson && (
          <div style={{ padding: "12px 16px" }}>
            <textarea
              className="text-area mono"
              readOnly
              value={exportedJson}
              style={{ minHeight: 96 }}
            />
          </div>
        )}
      </SettingsSection>

      <SettingsSection caption="Restore from JSON">
        <SettingsRow
          title="Replace existing macros & rules"
          description="When off, existing triggers merge and update without deleting others."
          control={
            <Switch
              label="Replace existing macros and rules"
              checked={replaceExisting}
              onChange={setReplaceExisting}
            />
          }
        />
        <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => loadFileText(e.target.files?.[0], setImportJsonText)}
          />
          <textarea
            className="text-area mono"
            placeholder="Paste exported Replacer JSON backup here..."
            value={importJsonText}
            onChange={(e) => setImportJsonText(e.target.value)}
          />
          {jsonPreview && (
            <div
              className="warn-banner"
              role={jsonPreview.valid ? "status" : "alert"}
              style={{ marginTop: 4 }}
            >
              {jsonPreview.valid ? (
                <>
                  Preview ({replaceExisting ? "will replace existing data" : "will merge with existing data"}):{" "}
                  <strong className="tnum">{jsonPreview.macros}</strong> macros ·{" "}
                  <strong className="tnum">{jsonPreview.words}</strong> Word Guard words ·{" "}
                  <strong className="tnum">{jsonPreview.appRules}</strong> App Rules
                  {jsonPreview.hasSettings ? " · Settings included" : ""}
                  {jsonPreview.duplicateTriggers.length > 0
                    ? ` · Duplicate triggers in file (first kept, extras skipped): ${jsonPreview.duplicateTriggers.join(", ")}`
                    : ""}
                </>
              ) : (
                <>{jsonPreview.error}</>
              )}
            </div>
          )}
          <div>
            <button
              type="button"
              className="btn"
              disabled={!importJsonText.trim() || Boolean(jsonPreview && !jsonPreview.valid)}
              onClick={() => void handleImportJson()}
            >
              {replaceExisting ? "Replace data and import JSON" : "Import JSON backup"}
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection
        caption={
          license.active || license.trial_active
            ? "One-way import from Espanso YAML"
            : "One-way import from Espanso YAML (Pro)"
        }
      >
        <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
          <input
            type="file"
            accept=".yml,.yaml"
            onChange={(e) => loadFileText(e.target.files?.[0], setEspansoYamlText)}
          />
          <textarea
            className="text-area mono"
            placeholder={'matches:\n  - trigger: ":omw"\n    replace: "on my way"\n    word: true'}
            value={espansoYamlText}
            onChange={(e) => setEspansoYamlText(e.target.value)}
          />
          <div>
            <button type="button" className="btn" onClick={() => void handleImportEspanso()}>
              Import Espanso YAML
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection caption="One-way import from TextExpander (CSV or .textexpander XML)">
        <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
          <input
            type="file"
            accept=".csv,.textexpander,.xml,.plist"
            onChange={(e) => loadFileText(e.target.files?.[0], setTextExpanderRaw)}
          />
          <textarea
            className="text-area mono"
            placeholder={'abbreviation,expansion,label\n;addr,"123 Main St, Suite 4",Office'}
            value={textExpanderRaw}
            onChange={(e) => setTextExpanderRaw(e.target.value)}
          />
          <div>
            <button
              type="button"
              className="btn"
              disabled={!textExpanderRaw.trim()}
              onClick={() => void handleImportTextExpander()}
            >
              Import TextExpander
            </button>
          </div>
        </div>
      </SettingsSection>
    </div>
  );
}
