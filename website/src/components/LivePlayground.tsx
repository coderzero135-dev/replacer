import { useMemo, useRef, useState } from "react";
import { ClientOs, getOsCopy } from "../data/platform";
import {
  PLAYGROUND_MACROS,
  PLAYGROUND_SYMSPELL,
  SitePalette,
} from "../data/siteData";

interface LivePlaygroundProps {
  os?: ClientOs;
  palette?: SitePalette;
  onPaletteChange?: (p: SitePalette) => void;
}

function adaptCase(triggerTyped: string, expansion: string): string {
  const letters = triggerTyped.replace(/[^a-zA-Z]/g, "");
  if (!letters) return expansion;
  if (letters.length > 1 && letters === letters.toUpperCase()) {
    return expansion.toUpperCase();
  }
  if (
    letters[0] === letters[0].toUpperCase() &&
    letters.slice(1) === letters.slice(1).toLowerCase()
  ) {
    return expansion.charAt(0).toUpperCase() + expansion.slice(1);
  }
  return expansion;
}

function applyCasingFixes(word: string): string | null {
  if (word === "i") return "I";
  if (word.length >= 2) {
    const first = word[0];
    const rest = word.slice(1);
    if (
      first >= "a" &&
      first <= "z" &&
      rest === rest.toUpperCase() &&
      rest !== rest.toLowerCase()
    ) {
      return first.toUpperCase() + rest.toLowerCase();
    }
  }
  if (word.length >= 3) {
    const c0 = word[0];
    const c1 = word[1];
    const c2 = word[2];
    if (
      c0 >= "A" &&
      c0 <= "Z" &&
      c1 >= "A" &&
      c1 <= "Z" &&
      c2 >= "a" &&
      c2 <= "z"
    ) {
      return c0 + c1.toLowerCase() + word.slice(2);
    }
  }
  return null;
}

function formatLocalDateYmd(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function renderVariables(template: string): string {
  const now = new Date();
  const dateStr = formatLocalDateYmd(now);
  const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return template
    .replaceAll("{date}", dateStr)
    .replaceAll("{time}", timeStr)
    .replaceAll("{{command}}", "winver");
}

const PREFIX_CORPUS = [
  "definitely",
  "default",
  "define",
  "deployed",
  "replacement",
  "replacer",
  "restart",
  "tomorrow",
  "tonight",
  "today",
  "support",
  "shortcut",
  "offline",
  "instant",
  "keyboard",
];

const TYPO_DEMOS = ["definately", "recieve", "THis", "hELLO"];

export function LivePlayground({ os = "windows" }: LivePlaygroundProps) {
  const osCopy = getOsCopy(os);
  const [text, setText] = useState(
    "Type \u2018definately \u2019, \u2018THis \u2019, \u2018omw \u2019, or \u2018sig \u2019 here -> "
  );
  const [paused, setPaused] = useState(false);
  const [autocorrectOn, setAutocorrectOn] = useState(true);
  const [statusNote, setStatusNote] = useState(
    "Autocorrect and macros ready. Type a typo or trigger."
  );
  const [lastUndo, setLastUndo] = useState<{ before: string; label: string } | null>(
    null
  );
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const currentWord = useMemo(() => {
    const m = text.match(/([A-Za-z]+)$/);
    return m ? m[1] : "";
  }, [text]);

  const suggestions = useMemo(() => {
    if (paused) return [];
    const low = currentWord.toLowerCase();
    if (low.length >= 2) {
      const hits = PREFIX_CORPUS.filter((w) => w.startsWith(low) && w !== low);
      return hits.slice(0, 3);
    }
    return ["definitely", "replacer", "tomorrow"];
  }, [currentWord, paused]);

  function applySuggestion(pick: string) {
    if (!currentWord) {
      const next = text + pick + " ";
      setLastUndo({ before: text, label: `Inserted "${pick}"` });
      setText(next);
      setStatusNote(`Inserted \u201c${pick}\u201d from suggestion pill`);
      textareaRef.current?.focus();
      return;
    }
    const base = text.slice(0, text.length - currentWord.length);
    const next = base + pick + " ";
    setLastUndo({ before: text, label: `${currentWord} -> ${pick}` });
    setText(next);
    setStatusNote(`Completed \u201c${currentWord}\u201d to \u201c${pick}\u201d`);
    textareaRef.current?.focus();
  }

  function processBoundary(nextVal: string, boundaryChar: string) {
    const beforeBoundary = nextVal.slice(0, -1);
    const match = beforeBoundary.match(/([A-Za-z]+)$/);
    if (!match) return nextVal;

    const typedWord = match[1];
    const prefix = beforeBoundary.slice(0, beforeBoundary.length - typedWord.length);

    const macro = PLAYGROUND_MACROS.find(
      (m) => m.trigger.toLowerCase() === typedWord.toLowerCase()
    );
    if (macro) {
      const rendered = adaptCase(typedWord, renderVariables(macro.body));
      const updated = prefix + rendered + boundaryChar;
      setLastUndo({ before: beforeBoundary, label: `${typedWord} -> macro` });
      setStatusNote(`Expanded macro \u201c${typedWord}\u201d (Backspace reverts)`);
      return updated;
    }

    if (autocorrectOn) {
      const typoFix = PLAYGROUND_SYMSPELL[typedWord.toLowerCase()];
      if (typoFix) {
        const cased = adaptCase(typedWord, typoFix);
        const updated = prefix + cased + boundaryChar;
        setLastUndo({ before: beforeBoundary, label: `${typedWord} -> ${cased}` });
        setStatusNote(`Corrected \u201c${typedWord}\u201d to \u201c${cased}\u201d`);
        return updated;
      }

      const casingFix = applyCasingFixes(typedWord);
      if (casingFix && casingFix !== typedWord) {
        const updated = prefix + casingFix + boundaryChar;
        setLastUndo({ before: beforeBoundary, label: `${typedWord} -> ${casingFix}` });
        setStatusNote(`Repaired casing: \u201c${typedWord}\u201d to \u201c${casingFix}\u201d`);
        return updated;
      }
    }

    return nextVal;
  }

  function handleChange(nextVal: string) {
    if (paused || nextVal.length < text.length) {
      setText(nextVal);
      return;
    }
    const lastChar = nextVal.slice(-1);
    if (lastChar === " " || lastChar === "." || lastChar === ",") {
      const transformed = processBoundary(nextVal, lastChar);
      setText(transformed);
      return;
    }
    setText(nextVal);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.ctrlKey && e.altKey && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setPaused((p) => {
        const next = !p;
        setStatusNote(next ? `Paused via ${osCopy.pauseShortcut}` : "Engine active");
        return next;
      });
      return;
    }
    if (!paused && e.key === "Tab" && suggestions.length > 0) {
      e.preventDefault();
      applySuggestion(suggestions[0]);
      return;
    }
    if (!paused && e.altKey && ["1", "2", "3"].includes(e.key)) {
      const idx = Number(e.key) - 1;
      if (suggestions[idx]) {
        e.preventDefault();
        applySuggestion(suggestions[idx]);
      }
      return;
    }
    if (e.key === "Backspace" && lastUndo) {
      e.preventDefault();
      setText(lastUndo.before);
      setStatusNote(`Reverted (${lastUndo.label})`);
      setLastUndo(null);
    }
  }

  function injectSampleTrigger(trig: string) {
    const sep = text.length === 0 || text.endsWith(" ") || text.endsWith("\n") ? "" : " ";
    const raw = text + sep + trig + " ";
    const updated = paused ? raw : processBoundary(raw, " ");
    setText(updated);
    textareaRef.current?.focus();
  }

  return (
    <section id="playground" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">Try it live</div>
            <h2 className="section-title">Test fixes and shortcuts right here</h2>
          </div>
          <p className="section-sub">
            A simplified demo of what the app does. Try{" "}
            <span className="mono">definately</span>,{" "}
            <span className="mono">THis</span>, <span className="mono">omw</span>, or{" "}
            <span className="mono">sig</span> inside the box.
          </p>
        </div>

        <div className="playground-grid">
          <div className="surface-card playground-editor">
            <div className="pg-toolbar">
              <div className="pg-presets" role="group" aria-label="Demo engine controls">
                <button
                  type="button"
                  className="pg-chip-btn"
                  aria-pressed={!paused}
                  onClick={() => {
                    setPaused(false);
                    setStatusNote("Demo engine active");
                  }}
                >
                  Engine active
                </button>
                <button
                  type="button"
                  className="pg-chip-btn"
                  aria-pressed={autocorrectOn}
                  onClick={() => {
                    setAutocorrectOn((v) => !v);
                    setStatusNote(!autocorrectOn ? "Autocorrect turned on" : "Autocorrect turned off");
                  }}
                >
                  Autocorrect {autocorrectOn ? "on" : "off"}
                </button>
                <button
                  type="button"
                  className="pg-chip-btn"
                  aria-pressed={paused}
                  onClick={() => {
                    setPaused(true);
                    setStatusNote("Demo engine paused");
                  }}
                >
                  Paused
                </button>
                <button
                  type="button"
                  className="pg-chip-btn"
                  onClick={() => {
                    setText("");
                    setLastUndo(null);
                    setStatusNote("Cleared demo box");
                    textareaRef.current?.focus();
                  }}
                >
                  Clear
                </button>
              </div>
            </div>

            <label htmlFor="live-playground-input" className="sr-only">
              Live Replacer typing playground
            </label>
            <textarea
              id="live-playground-input"
              ref={textareaRef}
              className="pg-textarea"
              value={text}
              onChange={(e) => handleChange(e.target.value)}
              onKeyDown={handleKeyDown}
            />

            <div className="pg-floating-pill">
              <div className="pg-pill-picks" aria-label="Word completion suggestions">
                {suggestions.length === 0 ? (
                  <span className="mono" style={{ fontSize: 12.5, color: "var(--muted)" }}>
                    Suggestion pill hidden while paused
                  </span>
                ) : (
                  suggestions.map((word, idx) => (
                    <button
                      key={word}
                      type="button"
                      className="pg-pick-btn"
                      onClick={() => applySuggestion(word)}
                    >
                      <span>{word}</span>
                      <span className="kbd-chip">{idx === 0 ? "Tab" : `${osCopy.altKey}+${idx + 1}`}</span>
                    </button>
                  ))
                )}
              </div>
              <div className="pg-status" role="status" aria-live="polite">
                {statusNote}
              </div>
            </div>
          </div>

          <aside className="surface-card pg-sidebar" aria-label="Sample typos and triggers">
            <div>
              <span className="badge-tag">Quick samples</span>
              <p style={{ margin: "8px 0 0", fontSize: 14, color: "var(--muted)" }}>
                Insert a typo or shortcut below, or press Backspace right after a
                change to revert it.
              </p>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {TYPO_DEMOS.map((typo) => (
                <button
                  key={typo}
                  type="button"
                  className="pg-chip-btn mono"
                  onClick={() => injectSampleTrigger(typo)}
                >
                  {typo} + Space
                </button>
              ))}
            </div>

            <div className="pg-macro-list">
              {PLAYGROUND_MACROS.map((m) => (
                <button
                  key={m.trigger}
                  type="button"
                  className="pg-macro-item"
                  onClick={() => injectSampleTrigger(m.trigger)}
                >
                  <div>
                    <div className="mono" style={{ fontWeight: 600, color: "var(--accent)" }}>
                      {m.trigger}
                    </div>
                    <div style={{ fontSize: 13, color: "var(--muted)" }}>
                      {m.body.replace(/\n/g, " · ").slice(0, 42)}
                    </div>
                  </div>
                  <span className="kbd-chip">+ Space</span>
                </button>
              ))}
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
