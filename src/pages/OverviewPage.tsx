import { useEffect } from "react";
import { useReplacerStore } from "../app/store";
import { formatShortcut } from "../app/types";
import { CountUp } from "../components/CountUp";

function buildSparklinePoints(counts: number[], width: number, height: number): string {
  if (counts.length === 0) return "";
  const maxVal = Math.max(1, ...counts);
  const stepX = counts.length === 1 ? width : width / (counts.length - 1);
  return counts
    .map((val, idx) => {
      const x = idx * stepX;
      const y = height - Math.max(3, (val / maxVal) * (height - 8));
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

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

  const daily = overview.daily_counts;
  const maxDaily = Math.max(1, ...daily.map((d) => d.count));
  const avgSaved =
    overview.total_fixes > 0
      ? Math.round(overview.estimated_keystrokes_saved / overview.total_fixes)
      : 0;

  const typeRows = [
    { id: "casing", label: "Casing", count: overview.casing_fixes, opacity: 1 },
    { id: "spelling", label: "Spelling", count: overview.autocorrects, opacity: 0.78 },
    { id: "macros", label: "Macros", count: overview.macros_expanded, opacity: 0.6 },
    { id: "punctuation", label: "Punctuation", count: overview.punctuation_fixes, opacity: 0.42 },
  ].sort((a, b) => b.count - a.count);
  const maxType = Math.max(1, ...typeRows.map((r) => r.count));

  const sparkCounts = daily.slice(-7).map((d) => d.count);
  const sparkW = 240;
  const sparkH = 64;
  const sparkLine = buildSparklinePoints(sparkCounts, sparkW, sparkH);
  const sparkArea = sparkLine ? `0,${sparkH} ${sparkLine} ${sparkW},${sparkH}` : "";

  const cardStyle: React.CSSProperties = {
    background: "var(--card, var(--surface))",
    border: "1px solid var(--border)",
    borderRadius: 14,
    padding: 18,
  };

  return (
    <div className="page active">
      <header className="page-header">
        <div>
          <h1 className="page-title">Overview</h1>
          <p className="page-subtitle">
            Counted from your local history. Nothing leaves this PC.
          </p>
        </div>
        <button
          type="button"
          className="btn"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            borderRadius: 999,
            padding: "0 14px",
            height: 36,
          }}
          onClick={() => void togglePaused()}
        >
          <span
            aria-hidden="true"
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: settings.paused ? "var(--muted)" : "var(--accent)",
            }}
          />
          <span>{settings.paused ? "Paused" : "Active"}</span>
          <span className="kbd-chip">{formatShortcut("pause")}</span>
        </button>
      </header>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(250px, 1fr) minmax(300px, 1.45fr)",
          gap: 14,
        }}
      >
        {/* Hero Today Card */}
        <section
          style={{
            ...cardStyle,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            gap: 14,
          }}
        >
          <div>
            <div style={{ fontSize: 13, color: "var(--muted)", fontWeight: 500 }}>
              Fixes today
            </div>
            <div
              className="tnum"
              style={{
                fontSize: 54,
                fontWeight: 700,
                lineHeight: 1.05,
                letterSpacing: "-0.03em",
                marginTop: 8,
                color: "var(--text)",
              }}
            >
              <CountUp to={overview.today_fixes} />
            </div>
            <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 8 }}>
              Spelling, casing, punctuation, and macros
            </div>
          </div>

          {sparkLine ? (
            <svg
              viewBox={`0 0 ${sparkW} ${sparkH}`}
              preserveAspectRatio="none"
              aria-hidden="true"
              style={{ width: "100%", height: 64, display: "block" }}
            >
              <polygon points={sparkArea} fill="var(--accent)" opacity="0.14" />
              <polyline
                points={sparkLine}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : (
            <div style={{ fontSize: 12, color: "var(--muted)" }}>
              Type in any app to see today&rsquo;s activity curve.
            </div>
          )}
        </section>

        {/* Right Top Column */}
        <div style={{ display: "grid", gap: 14 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            <section style={cardStyle}>
              <div style={{ fontSize: 13, color: "var(--muted)", fontWeight: 500 }}>
                All-time fixes
              </div>
              <div
                className="tnum"
                style={{ fontSize: 30, fontWeight: 700, marginTop: 6, color: "var(--text)" }}
              >
                <CountUp to={overview.total_fixes} />
              </div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>
                Stored on this device
              </div>
            </section>

            <section style={cardStyle}>
              <div style={{ fontSize: 13, color: "var(--muted)", fontWeight: 500 }}>
                Keystrokes saved
              </div>
              <div
                className="tnum"
                style={{ fontSize: 30, fontWeight: 700, marginTop: 6, color: "var(--text)" }}
              >
                <CountUp to={overview.estimated_keystrokes_saved} />
              </div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>
                {avgSaved > 0 ? `Est. about ${avgSaved} per fix` : "Estimated locally"}
              </div>
            </section>
          </div>

          <section style={cardStyle}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                marginBottom: 12,
              }}
            >
              <span style={{ fontSize: 13.5, fontWeight: 600, color: "var(--text)" }}>
                By type
              </span>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>All time</span>
            </div>
            <div style={{ display: "grid", gap: 10 }}>
              {typeRows.map((row) => (
                <div
                  key={row.id}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "92px 1fr 48px",
                    alignItems: "center",
                    gap: 10,
                    fontSize: 13,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span
                      aria-hidden="true"
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 2,
                        flexShrink: 0,
                        background: "var(--accent)",
                        opacity: row.opacity,
                      }}
                    />
                    <span style={{ color: "var(--text)" }}>{row.label}</span>
                  </div>
                  <div
                    style={{
                      height: 6,
                      borderRadius: 999,
                      background: "var(--border)",
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width: `${row.count === 0 ? 0 : Math.max(4, Math.round((row.count / maxType) * 100))}%`,
                        borderRadius: 999,
                        background: "var(--accent)",
                        opacity: row.opacity,
                      }}
                    />
                  </div>
                  <span
                    className="tnum"
                    style={{ textAlign: "right", fontWeight: 600, color: "var(--text)" }}
                  >
                    {row.count}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Bottom Bento Row */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(320px, 1.85fr) minmax(200px, 0.85fr)",
          gap: 14,
          marginTop: 14,
        }}
      >
        <section style={cardStyle}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              marginBottom: 14,
            }}
          >
            <span style={{ fontSize: 13.5, fontWeight: 600, color: "var(--text)" }}>
              Last 14 days
            </span>
            <span style={{ fontSize: 12, color: "var(--muted)" }}>
              Fixes per day, all types
            </span>
          </div>

          {daily.length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--muted)", padding: "24px 0" }}>
              No fixes recorded in SQLite yet. Type a macro or fix in any app to see live activity.
            </div>
          ) : (
            <div
              className="daily-bars"
              aria-label="Fixes per day"
              style={{ alignItems: "flex-end", height: 120 }}
            >
              {daily.map((d, idx) => {
                const isToday = idx === daily.length - 1;
                return (
                  <div key={d.day} className="daily-col" title={`${d.day}: ${d.count} fixes`}>
                    <div
                      className="daily-bar"
                      style={{
                        height: `${d.count === 0 ? 4 : Math.max(10, Math.round((d.count / maxDaily) * 100))}%`,
                        background: "var(--accent)",
                        opacity: d.count === 0 ? 0.2 : isToday ? 1 : 0.45,
                        borderRadius: "6px 6px 2px 2px",
                      }}
                    />
                    <span className="muted-meta tnum" style={{ fontSize: 10 }}>
                      {d.day.slice(8) || d.day.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <div style={{ display: "grid", gap: 14 }}>
          <button
            type="button"
            style={{
              ...cardStyle,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              textAlign: "left",
              cursor: "pointer",
              color: "inherit",
            }}
            onClick={() => setActivePage("macros")}
          >
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--text)" }}>
                Text macros
              </div>
              <div className="tnum" style={{ fontSize: 12, color: "var(--muted)", marginTop: 3 }}>
                {overview.active_macros_count} saved
              </div>
            </div>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--accent)" }}>
              Open
            </span>
          </button>

          <button
            type="button"
            style={{
              ...cardStyle,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              textAlign: "left",
              cursor: "pointer",
              color: "inherit",
            }}
            onClick={() => setActivePage("diagnostics")}
          >
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--text)" }}>
                Fix history
              </div>
              <div className="tnum" style={{ fontSize: 12, color: "var(--muted)", marginTop: 3 }}>
                {overview.total_fixes} events on this device
              </div>
            </div>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--accent)" }}>
              Open
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
