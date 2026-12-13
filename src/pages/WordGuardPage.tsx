import { useMemo, useState } from "react";
import { useReplacerStore } from "../app/store";
import { SearchIcon } from "../components/Icons";
import { SettingsSection } from "../components/SettingsGroup";

export function WordGuardPage() {
  const words = useReplacerStore((s) => s.wordGuard);
  const addWordGuard = useReplacerStore((s) => s.addWordGuard);
  const removeWordGuard = useReplacerStore((s) => s.removeWordGuard);
  const pushToast = useReplacerStore((s) => s.pushToast);

  const [newWord, setNewWord] = useState("");
  const [filter, setFilter] = useState("");

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return words;
    return words.filter((w) => w.word.includes(q));
  }, [words, filter]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const clean = newWord.trim();
    if (!clean) return;
    const saved = await addWordGuard(clean);
    if (saved) {
      setNewWord("");
      pushToast({ message: `Added "${saved.word}" to Word Guard` });
    }
  }

  return (
    <div className="page active">
      <header className="page-header">
        <div>
          <h1 className="page-title">Word guard</h1>
          <p className="page-subtitle">
            Protected words are never autocorrected. Undoing the same fix twice within 2 seconds adds it automatically.
          </p>
        </div>
        <span className="badge accent tnum">{words.length} protected</span>
      </header>

      <form className="inline-add-bar" onSubmit={(e) => void handleAdd(e)}>
        <input
          type="text"
          className="text-input"
          placeholder="Add protected term, handle, or jargon (e.g. tauri, nips)"
          value={newWord}
          onChange={(e) => setNewWord(e.target.value)}
        />
        <button type="submit" className="btn primary">
          Add word
        </button>
      </form>

      <SettingsSection caption="Protected vocabulary">
        <div className="macro-search-bar">
          <SearchIcon size={14} />
          <input
            type="text"
            className="macro-search-input"
            placeholder="Filter Word Guard entries..."
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>

        {visible.length === 0 ? (
          <div className="settings-row" style={{ color: "var(--muted)" }}>
            No Word Guard terms yet. Add custom jargon above or press Backspace twice on unwanted fixes.
          </div>
        ) : (
          <div className="chip-wall">
            {visible.map((w) => (
              <span key={w.id} className="guard-pill">
                <span>{w.word}</span>
                <button
                  type="button"
                  className="guard-remove"
                  aria-label={`Remove ${w.word}`}
                  onClick={() => {
                    void removeWordGuard(w.id).then(() => {
                      pushToast({
                        message: `Removed "${w.word}"`,
                        actionLabel: "Undo",
                        onAction: () => {
                          void addWordGuard(w.word);
                        },
                      });
                    });
                  }}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </SettingsSection>
    </div>
  );
}
