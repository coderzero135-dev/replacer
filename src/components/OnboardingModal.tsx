import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { invokeSafe, useReplacerStore } from "../app/store";
import { formatShortcut, isMacPlatform } from "../app/types";
import { BrandMarkIcon } from "./Icons";

interface MacPermissionsStatus {
  accessibility: boolean;
  input_monitoring: boolean;
  all_granted: boolean;
  explanation: string;
}

export function OnboardingModal() {
  const settings = useReplacerStore((s) => s.settings);
  const loaded = useReplacerStore((s) => s.loaded);
  const saveSettings = useReplacerStore((s) => s.saveSettings);
  const pushToast = useReplacerStore((s) => s.pushToast);

  const isMac = isMacPlatform();
  const [macPerms, setMacPerms] = useState<MacPermissionsStatus | null>(null);

  const shouldShow = loaded && !settings.onboarding_completed;

  useEffect(() => {
    if (!shouldShow || !isMac) return;
    let active = true;

    async function poll() {
      const status = await invokeSafe<MacPermissionsStatus>("get_mac_permissions", {
        prompt: false,
      });
      if (active && status) {
        setMacPerms(status);
      }
    }

    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [shouldShow, isMac]);

  if (!shouldShow) return null;

  async function requestMacAccess() {
    const status = await invokeSafe<MacPermissionsStatus>("get_mac_permissions", {
      prompt: true,
    });
    if (status) setMacPerms(status);
  }

  async function finishOnboarding() {
    if (isMac) {
      const started = await invokeSafe<boolean>("start_mac_runtime_after_onboarding");
      if (started === false) {
        pushToast({
          message: "Grant both Accessibility and Input Monitoring before continuing.",
        });
        return;
      }
    }
    await saveSettings({ ...settings, onboarding_completed: true });
    pushToast({ message: "Replacer is ready offline." });
  }

  return (
    <div className="palette-backdrop" role="dialog" aria-modal="true" aria-label="Welcome to Replacer">
      <motion.div
        className="palette-modal"
        style={{ padding: 24, width: "min(520px, calc(100vw - 40px))" }}
        initial={{ opacity: 0, y: 8, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
          <span className="brand-mark" style={{ width: 28, height: 28, borderRadius: 8 }}>
            <BrandMarkIcon />
          </span>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 650 }}>Welcome to Replacer</h2>
            <div className="muted-meta">100% offline text expansion & autocorrect · by nips</div>
          </div>
        </div>

        {isMac ? (
          <>
            <p style={{ margin: "10px 0 14px", color: "var(--muted)", fontSize: 13 }}>
              {macPerms?.explanation ??
                "macOS requires Accessibility and Input Monitoring permissions before Replacer can watch keystrokes offline and expand macros across apps. The app cannot function without both."}
            </p>

            <div className="settings-group" style={{ marginBottom: 16 }}>
              <div className="settings-row">
                <div>
                  <div className="row-title">Accessibility</div>
                  <div className="row-desc">Reads focused caret position and sends macro text.</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className={`badge ${macPerms?.accessibility ? "accent" : "warn"}`}>
                    {macPerms?.accessibility ? "Granted" : "Required"}
                  </span>
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      void invokeSafe("open_mac_privacy_pane", { pane: "accessibility" })
                    }
                  >
                    Open
                  </button>
                </div>
              </div>
              <div className="settings-row">
                <div>
                  <div className="row-title">Input Monitoring</div>
                  <div className="row-desc">Receives global key events offline (never logged).</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className={`badge ${macPerms?.input_monitoring ? "accent" : "warn"}`}>
                    {macPerms?.input_monitoring ? "Granted" : "Required"}
                  </span>
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      void invokeSafe("open_mac_privacy_pane", { pane: "input_monitoring" })
                    }
                  >
                    Open
                  </button>
                </div>
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
              <button type="button" className="btn" onClick={() => void requestMacAccess()}>
                Request permissions
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={macPerms ? !macPerms.all_granted : false}
                onClick={() => void finishOnboarding()}
              >
                Continue
              </button>
            </div>
          </>
        ) : (
          <>
            <p style={{ margin: "10px 0 12px", color: "var(--muted)", fontSize: 13 }}>
              Everything is installed locally with zero internet access or extra runtimes needed.
              Password fields are skipped automatically, Backspace within 2 seconds reverts any fix,
              and <span className="kbd-chip">{formatShortcut("pause")}</span> toggles Pause/Resume
              with a quick HUD check.
            </p>
            <div className="settings-group" style={{ marginBottom: 16 }}>
              <div className="settings-row">
                <div>
                  <div className="row-title">9 languages offline</div>
                  <div className="row-desc">Switch languages anytime under Typo and casing.</div>
                </div>
                <span className="badge accent">Ready</span>
              </div>
              <div className="settings-row">
                <div>
                  <div className="row-title">1-click Starter macro packs</div>
                  <div className="row-desc">Open Text macros -&gt; Starter packs for instant replies.</div>
                </div>
                <span className="badge">Included</span>
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn primary"
                onClick={() => void finishOnboarding()}
              >
                Get started
              </button>
            </div>
          </>
        )}
      </motion.div>
    </div>
  );
}
