import { useState } from "react";
import { formatLocalDateYmd, invokeSafe, useReplacerStore } from "../app/store";

const DISMISS_STORAGE_KEY = "replacer.trialBannerDismissedDate";

function todayKey(): string {
  return formatLocalDateYmd();
}

export function TrialBanner() {
  const license = useReplacerStore((s) => s.license);
  const setActivePage = useReplacerStore((s) => s.setActivePage);

  const [dismissedDate, setDismissedDate] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage.getItem(DISMISS_STORAGE_KEY);
    } catch {
      return null;
    }
  });

  if (
    license.active ||
    !license.trial_active ||
    license.trial_days_remaining < 1 ||
    license.trial_days_remaining > 5 ||
    dismissedDate === todayKey()
  ) {
    return null;
  }

  const days = license.trial_days_remaining;
  const label =
    days === 1
      ? "1 day left in your trial. Your snippets and dictionaries stay saved either way."
      : `${days} days left in your trial. Your snippets and dictionaries stay saved either way.`;

  async function handleSeePlans() {
    const opened = await invokeSafe<string>("open_updates_page");
    if (!opened) {
      setActivePage("preferences");
    }
  }

  function handleDismissToday() {
    const key = todayKey();
    setDismissedDate(key);
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, key);
    } catch {
      // Ignore storage errors
    }
  }

  return (
    <div
      className="trial-quiet-banner"
      role="region"
      aria-label="Trial status"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        padding: "10px 14px",
        margin: "0 0 14px",
        borderRadius: 10,
        border: "1px solid var(--border-subtle, rgba(255,255,255,0.12))",
        background: "var(--surface-elevated, rgba(255,255,255,0.03))",
        fontSize: 13,
      }}
    >
      <span>{label}</span>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
        <button type="button" className="btn" onClick={() => void handleSeePlans()}>
          See plans
        </button>
        <button
          type="button"
          className="btn ghost"
          aria-label="Dismiss notice for today"
          onClick={handleDismissToday}
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
