import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import {
  DICTIONARY_LANGUAGES,
  installStarterPackMacros,
  nextLanguageList,
  STARTER_PACKS,
} from "../app/starterPacks";
import { invokeSafe, useReplacerStore } from "../app/store";
import { DictionaryLanguage, formatShortcut, isMacPlatform, PageId } from "../app/types";
import { BrandMarkIcon, PageIcon } from "./Icons";

interface MacPermissionsStatus {
  accessibility: boolean;
  input_monitoring: boolean;
  all_granted: boolean;
  explanation: string;
}

const APP_TOUR_MAP: Array<{
  page: PageId;
  section: "General" | "Controls" | "System";
  label: string;
  whereToClick: string;
}> = [
  {
    page: "overview",
    section: "General",
    label: "Overview",
    whereToClick: "See daily typo/macro counts & click Pause/Resume engine",
  },
  {
    page: "typo_casing",
    section: "General",
    label: "Typo and casing",
    whereToClick: "Pick Conservative/Balanced/Bold & toggle 9 languages",
  },
  {
    page: "suggestions",
    section: "General",
    label: "Word suggestions",
    whereToClick: "Toggle Tab & Alt+1..3 picks or reset learned n-grams",
  },
  {
    page: "macros",
    section: "General",
    label: "Text macros",
    whereToClick: "Click + New macro or Starter packs to build shortcuts",
  },
  {
    page: "word_guard",
    section: "Controls",
    label: "Word guard",
    whereToClick: "Add slang or names Replacer should never autocorrect",
  },
  {
    page: "app_rules",
    section: "Controls",
    label: "App rules",
    whereToClick: "Set any app (e.g. code.exe, games) to On, Suggest, or Off",
  },
  {
    page: "caret_pill",
    section: "Controls",
    label: "Caret pill",
    whereToClick: "Adjust pill placement (Above/Below), opacity & fade speed",
  },
  {
    page: "diagnostics",
    section: "System",
    label: "Diagnostics",
    whereToClick: "Inspect recent fix history rows or run Clear history (VACUUM)",
  },
  {
    page: "preferences",
    section: "System",
    label: "Preferences",
    whereToClick: "Themes, startup toggle, RPL1 license & Account portal",
  },
  {
    page: "backup",
    section: "System",
    label: "Backup and import",
    whereToClick: "Export/Import JSON backups or migrate Espanso YAML files",
  },
];

const SANDBOX_FIXES: Record<string, string> = {
  teh: "the",
  definately: "definitely",
  recieve: "receive",
  seperate: "separate",
  untill: "until",
  occured: "occurred",
  this: "This",
  hello: "Hello",
  i: "I",
  omw: "on my way there now!",
};

function simulateWordFix(word: string): string | null {
  if (word === "THis") return "This";
  if (word === "hELLO") return "Hello";
  if (word === "i") return "I";
  const mapped = SANDBOX_FIXES[word.toLowerCase()];
  if (!mapped) return null;
  if (word === word.toUpperCase() && word.length > 1) return mapped.toUpperCase();
  if (word[0] && word[0] === word[0].toUpperCase()) {
    return mapped[0].toUpperCase() + mapped.slice(1);
  }
  return mapped;
}

export function OnboardingModal() {
  const settings = useReplacerStore((s) => s.settings);
  const loaded = useReplacerStore((s) => s.loaded);
  const macros = useReplacerStore((s) => s.macros);
  const upsertMacro = useReplacerStore((s) => s.upsertMacro);
  const saveSettings = useReplacerStore((s) => s.saveSettings);
  const setActivePage = useReplacerStore((s) => s.setActivePage);
  const pushToast = useReplacerStore((s) => s.pushToast);

  const isMac = isMacPlatform();
  const [macPerms, setMacPerms] = useState<MacPermissionsStatus | null>(null);
  const [step, setStep] = useState<number>(isMac ? 0 : 1);
  const [sandboxText, setSandboxText] = useState("");
  const [sandboxBadge, setSandboxBadge] = useState("Try typing: THis definately omw ");
  const [lastUndo, setLastUndo] = useState<{ before: string; after: string } | null>(null);

  const shouldShow = loaded && !settings.onboarding_completed;

  useEffect(() => {
    if (!shouldShow) return;
    setStep(isMac ? 0 : 1);
  }, [isMac, shouldShow]);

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

  const activeLanguages: DictionaryLanguage[] =
    settings.engine.spell.languages && settings.engine.spell.languages.length > 0
      ? settings.engine.spell.languages
      : ["en"];

  const macLocked = isMac && step === 0 && (macPerms ? !macPerms.all_granted : true);

  async function requestMacAccess() {
    const status = await invokeSafe<MacPermissionsStatus>("get_mac_permissions", {
      prompt: true,
    });
    if (status) setMacPerms(status);
  }

  async function handleSandboxChange(nextValue: string) {
    if (lastUndo && sandboxText === lastUndo.after && nextValue === lastUndo.after.slice(0, -1)) {
      setSandboxText(lastUndo.before);
      setSandboxBadge(`Reverted -> "${lastUndo.before.trim()}"`);
      setLastUndo(null);
      return;
    }

    if (nextValue.endsWith(" ") && nextValue.length > sandboxText.length) {
      const withoutSpace = nextValue.slice(0, -1);
      const parts = withoutSpace.split(/(\s+)/);
      const lastWord = parts[parts.length - 1] ?? "";
      const fixed = simulateWordFix(lastWord);
      if (fixed && fixed !== lastWord) {
        parts[parts.length - 1] = fixed;
        const replaced = `${parts.join("")} `;
        setLastUndo({ before: nextValue, after: replaced });
        setSandboxText(replaced);
        setSandboxBadge(`Fixed: ${lastWord} -> ${fixed} (Backspace to undo)`);
        return;
      }
    }
    setLastUndo(null);
    setSandboxText(nextValue);
  }

  async function handleAddPack(packId: string) {
    const { packName, added } = await installStarterPackMacros(packId, macros, upsertMacro);
    pushToast({
      message:
        added > 0
          ? `Added ${added} starter macro(s) from ${packName}.`
          : `All ${packName} triggers already exist.`,
    });
  }

  function handleToggleLang(lang: DictionaryLanguage) {
    const next = nextLanguageList(settings.engine.spell.languages, lang);
    if (!next) return;
    void saveSettings({
      ...settings,
      engine: {
        ...settings.engine,
        spell: { ...settings.engine.spell, languages: next },
      },
    });
  }

  async function finishOnboarding(targetPage?: PageId) {
    if (isMac) {
      const started = await invokeSafe<boolean>("start_mac_runtime_after_onboarding");
      if (started === false) {
        pushToast({
          message: "Grant both Accessibility and Input Monitoring before continuing.",
        });
        setStep(0);
        return;
      }
    }
    if (targetPage) {
      setActivePage(targetPage);
    }
    await saveSettings({ ...settings, onboarding_completed: true });
    pushToast({ message: "Replacer is active offline." });
  }

  const totalSteps = 5;
  const visibleStep = step === 0 ? 1 : step;

  return (
    <div className="palette-backdrop" role="dialog" aria-modal="true" aria-label="Replacer quick tutorial">
      <motion.div
        className="palette-modal"
        style={{ padding: 24, width: "min(620px, calc(100vw - 32px))", maxHeight: "90vh", overflowY: "auto" }}
        initial={{ opacity: 0, y: 8, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            marginBottom: 14,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="brand-mark" style={{ width: 28, height: 28, borderRadius: 8 }}>
              <BrandMarkIcon />
            </span>
            <div>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 650 }}>Welcome to Replacer</h2>
              <div className="muted-meta">Complete interactive walkthrough &amp; app map</div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="badge tnum">
              {step === 0 ? "Permissions" : `Step ${visibleStep} of ${totalSteps}`}
            </span>
            {!macLocked && (
              <button
                type="button"
                className="btn"
                style={{ height: 28, fontSize: 12 }}
                onClick={() => void finishOnboarding()}
              >
                Skip
              </button>
            )}
          </div>
        </div>

        <AnimatePresence mode="wait">
          {step === 0 && isMac && (
            <motion.div
              key="step-0-mac"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
            >
              <p style={{ margin: "6px 0 14px", color: "var(--muted)", fontSize: 13 }}>
                {macPerms?.explanation ??
                  "macOS requires Accessibility and Input Monitoring permissions before Replacer can watch keystrokes offline and expand macros across apps."}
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
                  disabled={macLocked}
                  onClick={() => setStep(1)}
                >
                  Next: Tour -&gt;
                </button>
              </div>
            </motion.div>
          )}

          {step === 1 && (
            <motion.div
              key="step-1"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <div style={{ fontSize: 15, fontWeight: 600 }}>1. Autocorrect &amp; Casing</div>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 26, fontSize: 11.5 }}
                  onClick={() => void finishOnboarding("typo_casing")}
                >
                  Open Typo and casing -&gt;
                </button>
              </div>
              <p style={{ margin: "0 0 10px", color: "var(--muted)", fontSize: 13 }}>
                <strong>Where to go:</strong> Left sidebar -&gt; <strong>Typo and casing</strong> to
                pick <strong>Conservative</strong>, <strong>Balanced</strong>, or <strong>Bold</strong>{" "}
                autocorrect, capitalization rules, and punctuation spacing. Press{" "}
                <strong>Backspace</strong> within 2 seconds to undo any fix.
              </p>

              <div className="settings-group" style={{ marginBottom: 12, padding: 12 }}>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                  <span className="kbd-chip">teh -&gt; the</span>
                  <span className="kbd-chip">definately -&gt; definitely</span>
                  <span className="kbd-chip">THis -&gt; This</span>
                  <span className="kbd-chip">hELLO -&gt; Hello</span>
                  <span className="kbd-chip">i -&gt; I</span>
                </div>
                <input
                  type="text"
                  className="text-input"
                  aria-label="Try autocorrect live"
                  placeholder='Try typing "THis definately omw " here...'
                  value={sandboxText}
                  onChange={(e) => void handleSandboxChange(e.target.value)}
                  style={{ width: "100%" }}
                />
                <div className="muted-meta" style={{ marginTop: 8, color: "var(--accent)" }}>
                  {sandboxBadge}
                </div>
              </div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div
              key="step-2"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <div style={{ fontSize: 15, fontWeight: 600 }}>2. Text Shortcuts (Macros)</div>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 26, fontSize: 11.5 }}
                  onClick={() => void finishOnboarding("macros")}
                >
                  Open Text macros -&gt;
                </button>
              </div>
              <p style={{ margin: "0 0 10px", color: "var(--muted)", fontSize: 13 }}>
                <strong>How to make one:</strong> Sidebar -&gt; <strong>Text macros</strong> -&gt;
                click <strong>+ New macro</strong>, type a short trigger (like{" "}
                <span className="kbd-chip">omw</span>), add replacement text + variable chips (
                <span className="kbd-chip">{"{date}"}</span>,{" "}
                <span className="kbd-chip">{"{{cursor}}"}</span>), choose{" "}
                <strong>Space / Tab / Instantly</strong>, and click <strong>Save</strong>. Or add
                starter packs right here:
              </p>

              <div className="settings-group" style={{ marginBottom: 12 }}>
                {STARTER_PACKS.map((pack) => {
                  const alreadyAdded = pack.items.every((item) =>
                    macros.some((m) => m.trigger.toLowerCase() === item.trigger.toLowerCase())
                  );
                  return (
                    <div key={pack.id} className="settings-row">
                      <div>
                        <div className="row-title">{pack.name}</div>
                        <div className="row-desc">
                          {pack.items.map((i) => i.trigger).join(", ")} — {pack.summary}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn ${alreadyAdded ? "" : "primary"}`}
                        disabled={alreadyAdded}
                        onClick={() => void handleAddPack(pack.id)}
                      >
                        {alreadyAdded ? "Added" : "+ Add pack"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}

          {step === 3 && (
            <motion.div
              key="step-3"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <div style={{ fontSize: 15, fontWeight: 600 }}>
                  3. Cursor Pill, Languages &amp; Controls
                </div>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 26, fontSize: 11.5 }}
                  onClick={() => void finishOnboarding("caret_pill")}
                >
                  Open Caret pill -&gt;
                </button>
              </div>
              <p style={{ margin: "0 0 10px", color: "var(--muted)", fontSize: 13 }}>
                While typing, press <strong>Tab</strong> or <strong>Alt+1..3</strong> on the floating
                pill to complete words. Open <strong>Word guard</strong> to protect slang/names, or{" "}
                <strong>App rules</strong> to mute games &amp; terminals. Toggle languages below:
              </p>

              <div style={{ display: "flex", justifyContent: "center", marginBottom: 12 }}>
                <div className="caret-pill-preview">
                  <span className="pill-choice top">
                    <span>definitely</span>
                    <span className="kbd-chip">Tab</span>
                  </span>
                  <span className="pill-choice">
                    <span>default</span>
                    <span className="kbd-chip">{isMac ? "⌥2" : "Alt+2"}</span>
                  </span>
                  <span className="pill-choice">
                    <span>define</span>
                    <span className="kbd-chip">{isMac ? "⌥3" : "Alt+3"}</span>
                  </span>
                </div>
              </div>

              <div className="settings-group" style={{ padding: 12, marginBottom: 12 }}>
                <div className="swatch-grid" role="group" aria-label="Dictionary languages">
                  {DICTIONARY_LANGUAGES.map((lang) => {
                    const active = activeLanguages.includes(lang.id);
                    return (
                      <button
                        key={lang.id}
                        type="button"
                        className="swatch-btn"
                        aria-pressed={active}
                        onClick={() => handleToggleLang(lang.id)}
                      >
                        {lang.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}

          {step === 4 && (
            <motion.div
              key="step-4-map"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
            >
              <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>
                4. Complete Sidebar Map (Click Any Page To Jump)
              </div>
              <p style={{ margin: "0 0 10px", color: "var(--muted)", fontSize: 13 }}>
                Every feature sits inside these 10 tabs in the left floating sidebar. Click any item
                below to open it immediately:
              </p>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))",
                  gap: 8,
                  marginBottom: 8,
                }}
              >
                {APP_TOUR_MAP.map((item) => (
                  <button
                    key={item.page}
                    type="button"
                    onClick={() => void finishOnboarding(item.page)}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 10,
                      padding: "9px 11px",
                      borderRadius: 10,
                      border: "1px solid var(--border)",
                      background: "var(--surface-elevated)",
                      color: "var(--text)",
                      textAlign: "left",
                      cursor: "pointer",
                    }}
                  >
                    <span
                      className="tile"
                      style={{ width: 24, height: 24, flexShrink: 0, marginTop: 1 }}
                    >
                      <PageIcon page={item.page} />
                    </span>
                    <span style={{ display: "grid", gap: 2 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                        {item.label}{" "}
                        <span style={{ fontSize: 10.5, fontWeight: 500, color: "var(--muted)" }}>
                          · {item.section}
                        </span>
                      </span>
                      <span style={{ fontSize: 11.5, color: "var(--muted)", lineHeight: 1.35 }}>
                        {item.whereToClick}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </motion.div>
          )}

          {step === 5 && (
            <motion.div
              key="step-5"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <div style={{ fontSize: 15, fontWeight: 600 }}>
                  5. System Tray, Vault &amp; Quick Shortcuts
                </div>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 26, fontSize: 11.5 }}
                  onClick={() => void finishOnboarding("preferences")}
                >
                  Open Preferences -&gt;
                </button>
              </div>
              <p style={{ margin: "0 0 12px", color: "var(--muted)", fontSize: 13 }}>
                Closing this window keeps Replacer running silently in the background. Everything you
                need is one click away:
              </p>

              <div className="settings-group" style={{ marginBottom: 12 }}>
                <div className="settings-row">
                  <div>
                    <div className="row-title">System tray / menu bar icon</div>
                    <div className="row-desc">
                      Click to open Replacer; right-click to Pause, undo your last 5 fixes, or Quit.
                    </div>
                  </div>
                  <span className="badge accent">Background</span>
                </div>
                <div className="settings-row">
                  <div>
                    <div className="row-title">Pause / resume from any app</div>
                    <div className="row-desc">
                      Flashes a quick status HUD without leaving what you&apos;re typing.
                    </div>
                  </div>
                  <span className="kbd-chip">{formatShortcut("pause")}</span>
                </div>
                <div className="settings-row">
                  <div>
                    <div className="row-title">Jump to any setting or replay this tour</div>
                    <div className="row-desc">
                      Press <span className="kbd-chip">{formatShortcut("command")}</span> anywhere in
                      Replacer, or use Preferences -&gt; Account &amp; cloud vault / Replay tutorial.
                    </div>
                  </div>
                  <span className="badge">Protected</span>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {step > 0 && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              marginTop: 14,
              paddingTop: 12,
              borderTop: "1px solid var(--border)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6 }} role="tablist" aria-label="Tutorial steps">
              {[1, 2, 3, 4, 5].map((idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Step ${idx}`}
                  onClick={() => setStep(idx)}
                  style={{
                    width: step === idx ? 20 : 8,
                    height: 8,
                    borderRadius: 999,
                    border: 0,
                    padding: 0,
                    cursor: "pointer",
                    background: step === idx ? "var(--accent)" : "var(--border-strong, rgba(255,255,255,0.2))",
                    transition: "width 0.2s cubic-bezier(.32,.72,0,1), background 0.2s",
                  }}
                />
              ))}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {step > (isMac ? 0 : 1) && (
                <button type="button" className="btn" onClick={() => setStep((s) => s - 1)}>
                  Back
                </button>
              )}
              {step < totalSteps ? (
                <button type="button" className="btn primary" onClick={() => setStep((s) => s + 1)}>
                  Next -&gt;
                </button>
              ) : (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => void finishOnboarding("overview")}
                >
                  Start using Replacer
                </button>
              )}
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}
