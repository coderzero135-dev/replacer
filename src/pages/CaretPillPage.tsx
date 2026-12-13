import { useReplacerStore } from "../app/store";
import { CaretPlacement, formatShortcut, isMacPlatform } from "../app/types";
import { PageIcon } from "../components/Icons";
import { Segmented } from "../components/Segmented";
import { SettingsRow, SettingsSection } from "../components/SettingsGroup";
import { Switch } from "../components/Switch";

export function CaretPillPage() {
  const settings = useReplacerStore((s) => s.settings);
  const saveSettings = useReplacerStore((s) => s.saveSettings);
  const pill = settings.caret_pill;

  function updatePill<K extends keyof typeof pill>(key: K, value: (typeof pill)[K]) {
    void saveSettings({
      ...settings,
      caret_pill: { ...pill, [key]: value },
    });
  }

  return (
    <div className="page active">
      <header className="page-header">
        <div>
          <h1 className="page-title">Caret pill</h1>
          <p className="page-subtitle">
            Floating borderless, click-through suggestion pill anchored to your text caret.
          </p>
        </div>
      </header>

      <SettingsSection caption="Live pill preview">
        <div className="caret-stage">
          {pill.placement === "above" && (
            <div
              className="caret-pill-preview"
              style={{ opacity: pill.enabled ? pill.opacity : 0.35 }}
            >
              <span className="pill-choice top">
                <span>definitely</span>
                {pill.show_shortcut_badges && <span className="kbd-chip">Tab</span>}
              </span>
              <span className="pill-choice">
                <span>default</span>
                {pill.show_shortcut_badges && (
                  <span className="kbd-chip">{isMacPlatform() ? "⌥2" : "Alt+2"}</span>
                )}
              </span>
              <span className="pill-choice">
                <span>define</span>
                {pill.show_shortcut_badges && (
                  <span className="kbd-chip">{isMacPlatform() ? "⌥3" : "Alt+3"}</span>
                )}
              </span>
            </div>
          )}

          <div className="mono" style={{ fontSize: 13, color: "var(--muted)" }}>
            I will defi|
          </div>

          {pill.placement === "below" && (
            <div
              className="caret-pill-preview"
              style={{ opacity: pill.enabled ? pill.opacity : 0.35 }}
            >
              <span className="pill-choice top">
                <span>definitely</span>
                {pill.show_shortcut_badges && <span className="kbd-chip">Tab</span>}
              </span>
              <span className="pill-choice">
                <span>default</span>
                {pill.show_shortcut_badges && (
                  <span className="kbd-chip">{isMacPlatform() ? "⌥2" : "Alt+2"}</span>
                )}
              </span>
              <span className="pill-choice">
                <span>define</span>
                {pill.show_shortcut_badges && (
                  <span className="kbd-chip">{formatShortcut("pick1").replace("1", "3")}</span>
                )}
              </span>
            </div>
          )}
        </div>
      </SettingsSection>

      <SettingsSection caption="Position & appearance">
        <SettingsRow
          icon={<PageIcon page="caret_pill" />}
          title="Enable caret pill overlay"
          description="Never takes window focus and clamps cleanly inside the active monitor."
          control={
            <Switch
              label="Enable caret pill overlay"
              checked={pill.enabled}
              onChange={(v) => updatePill("enabled", v)}
            />
          }
        />
        <SettingsRow
          title="Placement relative to caret"
          description="Automatically shifts when near screen edges."
          control={
            <Segmented<CaretPlacement>
              id="pill-placement"
              ariaLabel="Caret pill placement"
              value={pill.placement}
              options={[
                { value: "above", label: "Above" },
                { value: "below", label: "Below" },
              ]}
              onChange={(v) => updatePill("placement", v)}
            />
          }
        />
        <SettingsRow
          title="Pill opacity"
          description="Controls translucency over the active editor."
          control={
            <div className="range-control">
              <input
                type="range"
                aria-label="Pill opacity"
                min={0.6}
                max={1}
                step={0.02}
                value={pill.opacity}
                onChange={(e) => updatePill("opacity", Number(e.target.value))}
              />
              <span className="mono tnum" style={{ width: 42, textAlign: "right" }}>
                {Math.round(pill.opacity * 100)}%
              </span>
            </div>
          }
        />
        <SettingsRow
          title="Vertical offset"
          description="Pixel spacing between the caret baseline and pill."
          control={
            <div className="range-control">
              <input
                type="range"
                aria-label="Vertical offset pixels"
                min={0}
                max={28}
                step={1}
                value={pill.vertical_offset}
                onChange={(e) => updatePill("vertical_offset", Number(e.target.value))}
              />
              <span className="mono tnum" style={{ width: 42, textAlign: "right" }}>
                {pill.vertical_offset}px
              </span>
            </div>
          }
        />
        <SettingsRow
          title="Auto-hide timer"
          description={`Fade in ${pill.fade_ms} ms, auto-hide after inactivity.`}
          control={
            <div className="range-control">
              <input
                type="range"
                aria-label="Auto-hide seconds"
                min={2}
                max={10}
                step={1}
                value={pill.auto_hide_seconds}
                onChange={(e) => updatePill("auto_hide_seconds", Number(e.target.value))}
              />
              <span className="mono tnum" style={{ width: 42, textAlign: "right" }}>
                {pill.auto_hide_seconds}s
              </span>
            </div>
          }
        />
        <SettingsRow
          title="Show shortcut badges"
          description="Displays Tab and Alt/Option+1..3 chips on candidates."
          control={
            <Switch
              label="Show shortcut badges"
              checked={pill.show_shortcut_badges}
              onChange={(v) => updatePill("show_shortcut_badges", v)}
            />
          }
        />
      </SettingsSection>
    </div>
  );
}
