import { listen } from "@tauri-apps/api/event";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { invokeSafe } from "../app/store";

interface PendingPromptPayload {
  id: number;
  trigger: string;
  fields: string[];
}

export function MacroPromptModal() {
  const [prompt, setPrompt] = useState<PendingPromptPayload | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<PendingPromptPayload>("replacer://prompt-requested", (ev) => {
      if (!active) return;
      const initial: Record<string, string> = {};
      for (const f of ev.payload.fields) initial[f] = "";
      setValues(initial);
      setPrompt(ev.payload);
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {
        // Browser fallback
      });

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  if (!prompt) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt) return;
    await invokeSafe("complete_macro_prompt", {
      promptId: prompt.id,
      values,
    });
    setPrompt(null);
  }

  return (
    <div className="palette-backdrop" role="dialog" aria-modal="true" aria-label="Macro variables">
      <motion.div
        className="palette-modal"
        style={{ padding: 20, width: "min(440px, calc(100vw - 40px))" }}
        initial={{ opacity: 0, y: 6, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
      >
        <h2 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 650 }}>
          Fill macro "{prompt.trigger}"
        </h2>
        <p className="row-desc" style={{ marginBottom: 14 }}>
          Supply custom variable values to insert the completed expansion.
        </p>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          style={{ display: "flex", flexDirection: "column", gap: 10 }}
        >
          {prompt.fields.map((field, idx) => (
            <label key={field} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span className="mono muted-meta">{`{{${field}}}`}</span>
              <input
                type="text"
                autoFocus={idx === 0}
                className="text-input"
                value={values[field] ?? ""}
                onChange={(e) =>
                  setValues((prev) => ({ ...prev, [field]: e.target.value }))
                }
              />
            </label>
          ))}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
            <button type="button" className="btn" onClick={() => setPrompt(null)}>
              Cancel
            </button>
            <button type="submit" className="btn primary">
              Insert expansion
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}
