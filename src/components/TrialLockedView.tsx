import { useState } from "react";
import { formatLocalDateYmd, invokeSafe, useReplacerStore } from "../app/store";

interface TrialLockedViewProps {
  justActivated: boolean;
  onActivatedSuccess: () => void;
  onContinueAfterActivation: () => void;
  onOpenSavedData: () => void;
}

function mapLicenseError(rawError?: string): string {
  const lower = (rawError ?? "").toLowerCase();
  if (lower.includes("enter a license key first") || lower.includes("empty")) {
    return "Enter a license key first";
  }
  if (lower.includes("different product")) {
    return "That key is for a different product.";
  }
  if (lower.includes("expired") || lower.includes("update pass")) {
    return "That license has expired.";
  }
  return "That key isn't valid. Check for typos and try again.";
}

export function TrialLockedView({
  justActivated,
  onActivatedSuccess,
  onContinueAfterActivation,
  onOpenSavedData,
}: TrialLockedViewProps) {
  const license = useReplacerStore((s) => s.license);
  const activateLicense = useReplacerStore((s) => s.activateLicense);
  const exportBackupJson = useReplacerStore((s) => s.exportBackupJson);
  const pushToast = useReplacerStore((s) => s.pushToast);

  const [licenseKey, setLicenseKey] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleBuyLicense() {
    const opened = await invokeSafe<string>("open_updates_page");
    if (!opened) {
      window.open("https://replacer.space/#pricing", "_blank", "noopener");
    }
  }

  async function handleExportData() {
    const json = await exportBackupJson();
    if (!json) {
      pushToast({ message: "Backup export requires desktop SQLite runtime." });
      return;
    }
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `replacer-backup-${formatLocalDateYmd()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ message: "Backup JSON downloaded." });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = licenseKey.trim();
    if (!trimmed) {
      setErrorMsg("Enter a license key first");
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    const res = await activateLicense(trimmed);
    setSubmitting(false);
    if (res.ok) {
      setLicenseKey("");
      onActivatedSuccess();
    } else {
      setErrorMsg(mapLicenseError(res.error));
    }
  }

  if (justActivated && license.active) {
    return (
      <div className="page active" style={{ maxWidth: 560, margin: "40px auto" }}>
        <div
          className="settings-card"
          style={{ padding: 28, display: "flex", flexDirection: "column", gap: 14 }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <h1 className="page-title" style={{ margin: 0 }}>
              License activated
            </h1>
            <span className="badge accent">Active</span>
          </div>
          <p className="page-subtitle" style={{ margin: 0 }}>
            Autocorrect, snippets, and predictions are back on. No restart needed.
          </p>
          <div style={{ paddingTop: 6 }}>
            <button type="button" className="btn primary" onClick={onContinueAfterActivation}>
              Continue to Replacer
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isClockIssue = license.tampered;

  return (
    <div className="page active" style={{ maxWidth: 560, margin: "36px auto" }}>
      <div
        className="settings-card"
        style={{ padding: 28, display: "flex", flexDirection: "column", gap: 16 }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <polyline points="12 7 12 12 15 14" />
          </svg>
          <h1 className="page-title" style={{ margin: 0 }}>
            {isClockIssue ? "System date looks incorrect" : "Your 14-day trial has ended"}
          </h1>
        </div>

        <p className="page-subtitle" style={{ margin: 0, lineHeight: 1.55 }}>
          {isClockIssue
            ? "Set your clock to the correct date and time to continue your trial."
            : "Autocorrect, snippets, and predictions are paused. Your data is safe and nothing was deleted."}
        </p>

        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <button type="button" className="btn primary" onClick={() => void handleBuyLicense()}>
            Buy a license
          </button>
          <button type="button" className="btn ghost" onClick={() => void handleExportData()}>
            Export my data
          </button>
          <button type="button" className="btn ghost" onClick={onOpenSavedData}>
            View saved data
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 10,
            paddingTop: 8,
            borderTop: "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
          }}
        >
          <label
            htmlFor="expired-license-key-input"
            style={{ fontSize: 13, fontWeight: 500, color: "var(--text-secondary)" }}
          >
            License key
          </label>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <input
              id="expired-license-key-input"
              type="text"
              className="text-input mono"
              placeholder="RPL1-..."
              value={licenseKey}
              onChange={(e) => {
                setLicenseKey(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              style={{ flex: "1 1 240px" }}
            />
            <button type="submit" className="btn" disabled={submitting}>
              {submitting ? "Activating..." : "Activate"}
            </button>
          </div>
          {errorMsg && (
            <div
              role="alert"
              style={{
                fontSize: 13,
                color: "#f87171",
                marginTop: 2,
              }}
            >
              {errorMsg}
            </div>
          )}
        </form>

        <p style={{ margin: 0, fontSize: 12, opacity: 0.72 }}>
          Replacer keeps a small trial record separate from your data so reinstalling doesn&apos;t restart the trial.
        </p>
      </div>
    </div>
  );
}
