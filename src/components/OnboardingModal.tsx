import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import {
  DICTIONARY_LANGUAGES,
  installStarterPackMacros,
  nextLanguageList,
  STARTER_PACKS,
} from "../app/starterPacks";
import { invokeSafe, useReplacerStore } from "../app/store";
import { DictionaryLanguage, formatShortcut, isMacPlatform } from "../app/types";
import { BrandMarkIcon } from "./Icons";

interface MacPermissionsStatus {
  accessibility: boolean;
  input_monitoring: boolean;
  all_granted: boolean;
  explanation: string;
}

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

  async function finishOnboarding() {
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
    await saveSettings({ ...settings, onboarding_completed: true });
    pushToast({ message: "Replacer is active offline." });
  }

  const totalSteps = 4;
  const visibleStep = step === 0 ? 1 : step;

  return (
    <div className="palette-backdrop" role="dialog" aria-modal="true" aria-label="Replacer quick tutorial">
      <motion.div
        className="palette-modal"
        style={{ padding: 24, width: "min(580px, calc(100vw - 36px))" }}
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
              <div className="muted-meta">100% offline autocorrect &amp; text expansion · Quick Tour</div>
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
              <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>
                1. Fixes typos &amp; capitalization in any app
              </div>
              <p style={{ margin: "0 0 12px", color: "var(--muted)", fontSize: 13 }}>
                As you finish typing a word in Discord, Gmail, Slack, or Word, Replacer repairs
                misspellings and Caps Lock slips automatically. Hit <strong>Backspace</strong> right
                after to revert — undo twice and it saves to <strong>Word Guard</strong>.
              </p>

              <div className="settings-group" style={{ marginBottom: 12, padding: 12 }}>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 6,
                    marginBottom: 10,
                  }}
                >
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
              <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>
                2. Expand short triggers into full replies
              </div>
              <p style={{ margin: "0 0 12px", color: "var(--muted)", fontSize: 13 }}>
                Type a short keyword like <span className="kbd-chip">omw</span> + Space to expand it
                into full paragraphs, dates (<span className="kbd-chip">{"{date}"}</span>), or cursor
                positions (<span className="kbd-chip">{"{{cursor}}"}</span>). Add starter packs now:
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
              <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>
                3. Cursor pill &amp; 9 offline languages
              </div>
              <p style={{ margin: "0 0 12px", color: "var(--muted)", fontSize: 13 }}>
                While you type, a subtle non-focus pill suggests completions near your cursor. Press{" "}
                <strong>Tab</strong> (or <strong>Alt+1..3</strong>) to accept, or just keep typing.
                Pick your active dictionary languages right here:
              </p>

              <div
                style={{
                  display: "flex",
                  justifyContent: "center",
                  marginBottom: 14,
                }}
              >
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
              key="step-4"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
            >
              <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>
                4. Private, fast &amp; always under your control
              </div>
              <p style={{ margin: "0 0 12px", color: "var(--muted)", fontSize: 13 }}>
                You&apos;re all set. Replacer stays minimized in your system tray so closing this
                window keeps it running quietly in the background.
              </p>

              <div className="settings-group" style={{ marginBottom: 12 }}>
                <div className="settings-row">
                  <div>
                    <div className="row-title">Pause or resume anywhere</div>
                    <div className="row-desc">Flashes a quick status HUD without leaving your app.</div>
                  </div>
                  <span className="kbd-chip">{formatShortcut("pause")}</span>
                </div>
                <div className="settings-row">
                  <div>
                    <div className="row-title">Password boxes skipped automatically</div>
                    <div className="row-desc">100% offline SQLite — zero keystroke telemetry or internet access.</div>
                  </div>
                  <span className="badge accent">Protected</span>
                </div>
                <div className="settings-row">
                  <div>
                    <div className="row-title">App Rules &amp; Quick Search</div>
                    <div className="row-desc">
                      Mute specific apps (e.g. VS Code / games) or press{" "}
                      <span className="kbd-chip">{formatShortcut("command")}</span> to jump anywhere.
                    </div>
                  </div>
                  <span className="badge">Ready</span>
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
              {[1, 2, 3, 4].map((idx) => (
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
                  onClick={() => void finishOnboarding()}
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
