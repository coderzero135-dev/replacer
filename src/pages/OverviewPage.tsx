import { useEffect } from "react";
import { useReplacerStore } from "../app/store";
import { formatShortcut } from "../app/types";
import { CountUp } from "../components/CountUp";
import { PageIcon } from "../components/Icons";
import { LinkRow, SettingsRow, SettingsSection } from "../components/SettingsGroup";
import { Switch } from "../components/Switch";

export function OverviewPage() {
  const overview = useReplacerStore((s) => s.overview);
  const settings = useReplacerStore((s) => s.settings);
  const togglePaused = useReplacerStore((s) => s.togglePaused);
  const setActivePage = useReplacerStore((s) => s.setActivePage);
  const refreshOverviewAndDiagnostics = useReplacerStore(
    (s) => s.refreshOverviewAndDiagnostics
  );

  useEffect(() => {
    void refreshOverviewAndDiagnostics();
  }, [refreshOverviewAndDiagnostics]);

  const maxDaily = Math.max(1, ...overview.daily_counts.map((d) => d.count));

  return (
    <div className="page active">
      <header className="page-header">
        <div>
          <h1 className="page-title">Overview</h1>
          <p className="page-subtitle">
            Live local statistics computed from SQLite fix history and macro counters.
          </p>
        </div>
        <button type="button" className="btn" onClick={() => void togglePaused()}>
          {settings.paused ? "Resume engine" : "Pause engine"}
          <span className="kbd-chip">{formatShortcut("pause")}</span>
        </button>
      </header>

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">Total fixes</div>
          <div className="stat-value">
            <CountUp to={overview.total_fixes} />
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Today</div>
          <div className="stat-value">
            <CountUp to={overview.today_fixes} />
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Keystrokes saved</div>
          <div className="stat-value">
            <CountUp to={overview.estimated_keystrokes_saved} />
          </div>
        </div>
      </div>

      <SettingsSection caption="Engine status">
        <SettingsRow
          icon={<PageIcon page="overview" />}
          title={settings.paused ? "Replacer is paused" : "Replacer is active offline"}
          description={`Global toggle shortcut: ${formatShortcut("pause")}. Password fields and secure input are always skipped.`}
          control={
            <Switch
              label="Toggle Replacer engine active"
              checked={!settings.paused}
              onChange={() => void togglePaused()}
            />
          }
        />
        <SettingsRow
          icon={<PageIcon page="macros" />}
          title="Macros expanded"
          description={`${overview.active_macros_count} saved macros · ${overview.word_guard_count} Word Guard entries`}
          control={<span className="badge accent tnum">{overview.macros_expanded}</span>}
        />
        <SettingsRow
          icon={<PageIcon page="typo_casing" />}
          title="Autocorrect & casing"
          description={`${overview.autocorrects} spelling · ${overview.casing_fixes} casing · ${overview.punctuation_fixes} punctuation`}
          control={
            <span className="badge tnum">
              {overview.autocorrects + overview.casing_fixes + overview.punctuation_fixes}
            </span>
          }
        />
      </SettingsSection>

      <SettingsSection caption="14-day activity">
        {overview.daily_counts.length === 0 ? (
          <div className="settings-row" style={{ color: "var(--muted)" }}>
            No fixes recorded in SQLite yet. Type a macro or fix in any app to see live activity.
          </div>
        ) : (
          <div className="daily-bars" aria-label="Fixes per day">
            {overview.daily_counts.map((d) => (
              <div key={d.day} className="daily-col" title={`${d.day}: ${d.count} fixes`}>
                <div
                  className="daily-bar"
                  style={{ height: `${Math.max(8, Math.round((d.count / maxDaily) * 100))}%` }}
                />
                <span className="muted-meta tnum" style={{ fontSize: 10 }}>
                  {d.day.slice(5)}
                </span>
              </div>
            ))}
          </div>
        )}
      </SettingsSection>

      <SettingsSection caption="Quick navigation">
        <LinkRow
          icon={<PageIcon page="macros" />}
          title="Manage text macros"
          description="Create snippets, date math placeholders, and live try-it rules."
          meta={`${overview.active_macros_count} macros`}
          onClick={() => setActivePage("macros")}
        />
        <LinkRow
          icon={<PageIcon page="diagnostics" />}
          title="Inspect fix history & storage"
          description="View recent events, SQLite path, or clear local history."
          meta={`${overview.total_fixes} logged`}
          onClick={() => setActivePage("diagnostics")}
        />
      </SettingsSection>
    </div>
  );
}
