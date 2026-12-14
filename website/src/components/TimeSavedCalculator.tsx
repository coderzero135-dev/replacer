import { useMemo, useState } from "react";

export function TimeSavedCalculator() {
  const [messagesPerDay, setMessagesPerDay] = useState(50);

  const stats = useMemo(() => {
    const typosFixedYear = Math.round(messagesPerDay * 0.45 * 260);
    const keystrokesSavedYear = Math.round(messagesPerDay * 18 * 260);
    const hoursSavedYear = (
      (typosFixedYear * 2.4 + (keystrokesSavedYear / 5.5)) /
      3600
    ).toFixed(1);
    return { typosFixedYear, keystrokesSavedYear, hoursSavedYear };
  }, [messagesPerDay]);

  return (
    <div className="surface-card roi-card" aria-label="Time saved calculator">
      <div className="roi-left">
        <span className="hud-tag">Time saved estimator</span>
        <h3 className="display" style={{ margin: "6px 0 4px", fontSize: 19 }}>
          How much time does Replacer give you back?
        </h3>
        <p style={{ margin: 0, fontSize: 13.5, color: "var(--muted)" }}>
          Slide to match how many Discord chats, support replies, or emails you write daily.
        </p>

        <div className="roi-slider-row">
          <label htmlFor="roi-msgs" style={{ fontSize: 13, fontWeight: 500 }}>
            Replies per day:{" "}
            <strong className="tnum" style={{ color: "var(--accent)" }}>
              {messagesPerDay}
            </strong>
          </label>
          <input
            id="roi-msgs"
            type="range"
            min={10}
            max={200}
            step={5}
            value={messagesPerDay}
            onChange={(e) => setMessagesPerDay(Number(e.target.value))}
            className="roi-range"
          />
        </div>
      </div>

      <div className="roi-metrics tnum">
        <div className="case-cell">
          <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
            TIME SAVED / YEAR
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 4, color: "var(--accent)" }}>
            {stats.hoursSavedYear} hrs
          </div>
        </div>
        <div className="case-cell">
          <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
            TYPOS AUTO-FIXED
          </div>
          <div style={{ fontSize: 22, fontWeight: 600, marginTop: 6 }}>
            {stats.typosFixedYear.toLocaleString()}
          </div>
        </div>
        <div className="case-cell">
          <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
            KEYSTROKES SKIPPED
          </div>
          <div style={{ fontSize: 22, fontWeight: 600, marginTop: 6 }}>
            {stats.keystrokesSavedYear.toLocaleString()}
          </div>
        </div>
      </div>
    </div>
  );
}
