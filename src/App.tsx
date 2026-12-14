import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { useReplacerStore } from "./app/store";
import { LicenseStatus } from "./app/types";
import { CommandPalette } from "./components/CommandPalette";
import { FloatingSidebar } from "./components/FloatingSidebar";
import { MacroPromptModal } from "./components/MacroPromptModal";
import { OnboardingModal } from "./components/OnboardingModal";
import { TitleBar } from "./components/TitleBar";
import { ToastViewport } from "./components/ToastViewport";
import { TrialBanner } from "./components/TrialBanner";
import { TrialLockedView } from "./components/TrialLockedView";
import { AppRulesPage } from "./pages/AppRulesPage";
import { BackupImportPage } from "./pages/BackupImportPage";
import { CaretPillOverlay } from "./pages/CaretPillOverlay";
import { CaretPillPage } from "./pages/CaretPillPage";
import { DiagnosticsPage } from "./pages/DiagnosticsPage";
import { OverviewPage } from "./pages/OverviewPage";
import { PreferencesPage } from "./pages/PreferencesPage";
import { TextMacrosPage } from "./pages/TextMacrosPage";
import { TypoCasingPage } from "./pages/TypoCasingPage";
import { WordGuardPage } from "./pages/WordGuardPage";
import { WordSuggestionsPage } from "./pages/WordSuggestionsPage";

export function App() {
  const isPillView =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("view") === "pill";

  const activePage = useReplacerStore((s) => s.activePage);
  const setActivePage = useReplacerStore((s) => s.setActivePage);
  const settings = useReplacerStore((s) => s.settings);
  const license = useReplacerStore((s) => s.license);
  const bootstrap = useReplacerStore((s) => s.bootstrap);
  const refreshOverviewAndDiagnostics = useReplacerStore(
    (s) => s.refreshOverviewAndDiagnostics
  );
  const pushToast = useReplacerStore((s) => s.pushToast);

  const [justActivatedFromLock, setJustActivatedFromLock] = useState(false);
  const [inspectDataWhileLocked, setInspectDataWhileLocked] = useState(false);

  useEffect(() => {
    if (isPillView) return;
    void bootstrap();
  }, [bootstrap, isPillView]);

  useEffect(() => {
    if (isPillView) return;
    let active = true;
    const unlisteners: Array<() => void> = [];

    async function subscribe() {
      try {
        const u1 = await listen<boolean>("replacer://pause-changed", () => {
          void bootstrap();
        });
        const u2 = await listen("replacer://fix", () => {
          void refreshOverviewAndDiagnostics();
        });
        const u3 = await listen<string>("replacer://word-guard-learned", (ev) => {
          void refreshOverviewAndDiagnostics();
          pushToast({ message: `Auto-added "${ev.payload}" to Word Guard` });
        });
        const u4 = await listen<{ active?: boolean }>("replacer://deep-link-license", (ev) => {
          void bootstrap();
          pushToast({
            message: ev.payload?.active
              ? "Pro license activated via replacer.space."
              : "License key received from replacer.space.",
          });
        });
        const u5 = await listen<string>("replacer://deep-link-error", (ev) => {
          pushToast({ message: ev.payload || "Deep-link activation failed." });
        });
        const u6 = await listen<string>("replacer://navigate", (ev) => {
          const valid = new Set([
            "overview",
            "typo_casing",
            "suggestions",
            "macros",
            "word_guard",
            "app_rules",
            "caret_pill",
            "diagnostics",
            "preferences",
            "backup",
          ]);
          if (valid.has(ev.payload)) {
            setActivePage(ev.payload as Parameters<typeof setActivePage>[0]);
          }
        });
        const u7 = await listen<LicenseStatus>("entitlement_changed", (ev) => {
          useReplacerStore.setState({ license: ev.payload });
          if (ev.payload.active || ev.payload.trial_active) {
            setInspectDataWhileLocked(false);
            void refreshOverviewAndDiagnostics();
          }
        });
        const u8 = await listen<string>("replacer://trial-ended-toast", (ev) => {
          pushToast({
            message: ev.payload || "Your trial has ended. Your data is safe.",
          });
        });
        if (active) {
          unlisteners.push(u1, u2, u3, u4, u5, u6, u7, u8);
        } else {
          u1();
          u2();
          u3();
          u4();
          u5();
          u6();
          u7();
          u8();
        }
      } catch {
        // Browser preview mode
      }
    }

    void subscribe();
    return () => {
      active = false;
      for (const unlisten of unlisteners) unlisten();
    };
  }, [bootstrap, isPillView, pushToast, refreshOverviewAndDiagnostics, setActivePage]);

  useEffect(() => {
    if (isPillView) return;
    const root = document.documentElement;
    root.setAttribute("data-palette", settings.palette);

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applyResolvedTheme = () => {
      const resolved =
        settings.theme_mode === "system"
          ? media.matches
            ? "dark"
            : "light"
          : settings.theme_mode;
      root.setAttribute("data-theme", resolved);
    };

    applyResolvedTheme();
    media.addEventListener("change", applyResolvedTheme);
    return () => media.removeEventListener("change", applyResolvedTheme);
  }, [settings.palette, settings.theme_mode]);

  function renderPage() {
    switch (activePage) {
      case "overview":
        return <OverviewPage />;
      case "typo_casing":
        return <TypoCasingPage />;
      case "suggestions":
        return <WordSuggestionsPage />;
      case "macros":
        return <TextMacrosPage />;
      case "word_guard":
        return <WordGuardPage />;
      case "app_rules":
        return <AppRulesPage />;
      case "caret_pill":
        return <CaretPillPage />;
      case "diagnostics":
        return <DiagnosticsPage />;
      case "preferences":
        return <PreferencesPage />;
      case "backup":
        return <BackupImportPage />;
    }
  }

  if (isPillView) {
    return <CaretPillOverlay />;
  }

  const isLocked =
    (!license.active && !license.trial_active) && (license.trial_expired || license.tampered);
  const showLockedScreen = (isLocked && !inspectDataWhileLocked) || justActivatedFromLock;

  return (
    <div className="window-shell">
      <TitleBar />

      <div className="workspace-body">
        <FloatingSidebar />
        <main className="content-viewport" key={showLockedScreen ? "locked" : activePage}>
          {showLockedScreen ? (
            <TrialLockedView
              justActivated={justActivatedFromLock}
              onActivatedSuccess={() => setJustActivatedFromLock(true)}
              onContinueAfterActivation={() => {
                setJustActivatedFromLock(false);
                setInspectDataWhileLocked(false);
              }}
              onOpenSavedData={() => {
                setInspectDataWhileLocked(true);
                setActivePage("backup");
              }}
            />
          ) : (
            <>
              <TrialBanner />
              {isLocked && (
                <div
                  className="trial-quiet-banner"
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
                  <span>
                    {license.tampered
                      ? "System date looks incorrect. Saved data remains available."
                      : "Your 14-day trial has ended. Saved data remains available."}
                  </span>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => setInspectDataWhileLocked(false)}
                  >
                    Activate license
                  </button>
                </div>
              )}
              {renderPage()}
            </>
          )}
        </main>
      </div>

      <ToastViewport />
      <CommandPalette />
      <OnboardingModal />
      <MacroPromptModal />
    </div>
  );
}
