import { useMemo, useRef, useState } from "react";
import {
  PALETTES,
  PLAYGROUND_MACROS,
  PLAYGROUND_SYMSPELL,
  SitePalette,
} from "../data/siteData";

interface LivePlaygroundProps {
  palette: SitePalette;
  onPaletteChange: (p: SitePalette) => void;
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

function renderVariables(template: string): string {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const timeStr = now.toTimeString().slice(0, 5);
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

export function LivePlayground({ palette, onPaletteChange }: LivePlaygroundProps) {
  const [text, setText] = useState(
    "Type 'definately ', 'THis ', 'omw ', or 'sig ' here -> "
  );
  const [paused, setPaused] = useState(false);
  const [autocorrectOn, setAutocorrectOn] = useState(true);
  const [statusNote, setStatusNote] = useState(
    "Autocorrect + Macros ready — try a typo or macro trigger"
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
      setStatusNote(`Accepted "${pick}" via Caret Pill`);
      return;
    }
    const base = text.slice(0, text.length - currentWord.length);
    const next = base + pick + " ";
    setLastUndo({ before: text, label: `${currentWord} -> ${pick}` });
    setText(next);
    setStatusNote(`Completed "${currentWord}" -> "${pick}"`);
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
      setStatusNote(`Expanded macro "${typedWord}" (Backspace reverts)`);
      return updated;
    }

    if (autocorrectOn) {
      const typoFix = PLAYGROUND_SYMSPELL[typedWord.toLowerCase()];
      if (typoFix) {
        const cased = adaptCase(typedWord, typoFix);
        const updated = prefix + cased + boundaryChar;
        setLastUndo({ before: beforeBoundary, label: `${typedWord} -> ${cased}` });
        setStatusNote(`SymSpell autocorrect: "${typedWord}" -> "${cased}"`);
        return updated;
      }

      const casingFix = applyCasingFixes(typedWord);
      if (casingFix && casingFix !== typedWord) {
        const updated = prefix + casingFix + boundaryChar;
        setLastUndo({ before: beforeBoundary, label: `${typedWord} -> ${casingFix}` });
        setStatusNote(`Casing rule: "${typedWord}" -> "${casingFix}"`);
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
        setStatusNote(next ? "Engine paused via Ctrl+Alt+A" : "Engine resumed");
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
            <div className="eyebrow">03 — INTERACTIVE SANDBOX</div>
            <h2 className="section-title">TEST AUTOCORRECT &amp; MACROS LIVE</h2>
          </div>
          <p className="section-sub">
            Try spelling fixes (<span className="mono">definately</span>,{" "}
            <span className="mono">recieve</span>, <span className="mono">THis</span>) or macro
            triggers (<span className="mono">omw</span>, <span className="mono">sig</span>) right
            inside the box.
          </p>
        </div>

        <div className="playground-grid">
          <div className="eng-box is-active playground-editor">
            <span className="corner-tick tl" />
            <span className="corner-tick tr" />
            <span className="corner-tick bl" />
            <span className="corner-tick br" />

            <div className="pg-toolbar">
              <div className="pg-presets">
                <button
                  type="button"
                  className="pg-chip-btn"
                  aria-pressed={!paused}
                  onClick={() => {
                    setPaused(false);
                    setStatusNote("Engine active — typing monitored in sandbox");
                  }}
                >
                  Engine Active
                </button>
                <button
                  type="button"
                  className="pg-chip-btn"
                  aria-pressed={autocorrectOn}
                  onClick={() => {
                    setAutocorrectOn((v) => !v);
                    setStatusNote(!autocorrectOn ? "SymSpell Autocorrect ON" : "SymSpell Autocorrect OFF");
                  }}
                >
                  Autocorrect {autocorrectOn ? "ON" : "OFF"}
                </button>
                <button
                  type="button"
                  className="pg-chip-btn"
                  aria-pressed={paused}
                  onClick={() => {
                    setPaused(true);
                    setStatusNote("Paused (Ctrl+Alt+A simulation)");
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
                    setStatusNote("Cleared sandbox buffer");
                    textareaRef.current?.focus();
                  }}
                >
                  Clear
                </button>
              </div>

              <div className="pg-presets" aria-label="Switch app theme">
                {(Object.keys(PALETTES) as SitePalette[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="pg-chip-btn"
                    aria-pressed={palette === id}
                    onClick={() => onPaletteChange(id)}
                  >
                    {PALETTES[id].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pg-textarea-wrap">
              <textarea
                ref={textareaRef}
                className="pg-textarea"
                aria-label="Live Replacer typing playground"
                value={text}
                onChange={(e) => handleChange(e.target.value)}
                onKeyDown={handleKeyDown}
              />
            </div>

            <div className="pg-floating-pill">
              <div className="pg-pill-picks">
                {suggestions.length === 0 ? (
                  <span className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>
                    Caret pill hidden while paused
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
                      <span className="kbd-chip">{idx === 0 ? "Tab" : `Alt+${idx + 1}`}</span>
                    </button>
                  ))
                )}
              </div>
              <span className="mono" style={{ fontSize: 11.5, color: "var(--accent)" }}>
                {statusNote}
              </span>
            </div>
          </div>

          <aside className="eng-box pg-sidebar">
            <span className="corner-tick tl" />
            <span className="corner-tick tr" />
            <span className="corner-tick bl" />
            <span className="corner-tick br" />
            <div>
              <div className="hud-tag">CLICK TO TEST TYPOS &amp; MACROS</div>
              <p style={{ margin: "6px 0 0", fontSize: 13, color: "var(--muted)" }}>
                Fire an autocorrect typo or macro trigger below, or press Backspace right after any
                fix to revert.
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
                    <div className="mono" style={{ fontWeight: 700, color: "var(--accent)" }}>
                      {m.trigger}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--muted)" }}>
                      {m.body.replace(/\n/g, " · ").slice(0, 38)}...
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
