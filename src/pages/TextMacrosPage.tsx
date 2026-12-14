import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useReplacerStore } from "../app/store";
import { ExpandOn, MacroPreviewResult, MacroRow } from "../app/types";
import { SearchIcon } from "../components/Icons";
import { Segmented } from "../components/Segmented";

const GROUPS = ["All", "Chat", "Email", "Support"] as const;
const VARIABLE_CHIPS = [
  "{date}",
  "{time}",
  "{clipboard}",
  "{{cursor}}",
  "{{date+3d}}",
  "{{custom}}",
];

interface StarterMacroTemplate {
  trigger: string;
  body: string;
  group: string;
}

const STARTER_PACKS: Array<{
  id: string;
  name: string;
  summary: string;
  items: StarterMacroTemplate[];
}> = [
  {
    id: "chat",
    name: "Chat & Discord",
    summary: "Quick everyday replies",
    items: [
      { trigger: "omw", body: "on my way there now!", group: "Chat" },
      { trigger: "brb", body: "be right back in a few minutes", group: "Chat" },
      { trigger: "lgtm", body: "Looks good to me — ready to ship!", group: "Chat" },
    ],
  },
  {
    id: "support",
    name: "Support Desk",
    summary: "Ticket troubleshooting",
    items: [
      {
        trigger: "tysup",
        body: "Thanks for reaching out! We received your ticket and are checking this now.",
        group: "Support",
      },
      {
        trigger: "repro",
        body: "Could you share your OS version and a quick screenshot so we can reproduce this right away?",
        group: "Support",
      },
      {
        trigger: "fixed",
        body: "This fix is live now — please update to the latest build and let us know if everything looks good!",
        group: "Support",
      },
    ],
  },
  {
    id: "email",
    name: "Work Email & Dates",
    summary: "Signatures & follow-ups",
    items: [
      { trigger: "sig", body: "Best,\n{{your_name}} · {date}", group: "Email" },
      {
        trigger: "fup",
        body: "Hi {{name}},\n\nChecking in on this from earlier — let me know when works best for you by {{date+3d}}.",
        group: "Email",
      },
      { trigger: "todayd", body: "{date} @ {time}", group: "Email" },
    ],
  },
];

export function TextMacrosPage() {
  const macros = useReplacerStore((s) => s.macros);
  const upsertMacro = useReplacerStore((s) => s.upsertMacro);
  const deleteMacro = useReplacerStore((s) => s.deleteMacro);
  const previewMacro = useReplacerStore((s) => s.previewMacro);
  const license = useReplacerStore((s) => s.license);
  const pushToast = useReplacerStore((s) => s.pushToast);

  const [search, setSearch] = useState("");
  const [tabGroup, setTabGroup] = useState<(typeof GROUPS)[number]>("All");
  const [selectedId, setSelectedId] = useState<number | null>(null);

  // Draft editor state
  const [trigger, setTrigger] = useState("");
  const [body, setBody] = useState("");
  const [group, setGroup] = useState("Chat");
  const [expandOn, setExpandOn] = useState<ExpandOn>("space");
  const [preview, setPreview] = useState<MacroPreviewResult | null>(null);
  const [tryInput, setTryInput] = useState("");
  const [tryNotice, setTryNotice] = useState("");
  const [showPacks, setShowPacks] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  async function installStarterPack(packId: string) {
    const pack = STARTER_PACKS.find((p) => p.id === packId);
    if (!pack) return;
    const existing = new Set(macros.map((m) => m.trigger.toLowerCase()));
    let added = 0;
    let firstCreated: MacroRow | null = null;
    for (const item of pack.items) {
      if (existing.has(item.trigger.toLowerCase())) continue;
      const created = await upsertMacro({
        id: null,
        trigger: item.trigger,
        body: item.body,
        group: item.group,
        expand_on: "space",
      });
      if (!created) break;
      added += 1;
      if (!firstCreated) firstCreated = created;
    }
    if (firstCreated) selectMacro(firstCreated);
    setShowPacks(false);
    pushToast({
      message:
        added > 0
          ? `Added ${added} starter macro(s) from ${pack.name}.`
          : `All ${pack.name} triggers already exist.`,
    });
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return macros.filter((m) => {
      const groupMatch = tabGroup === "All" || m.group.toLowerCase() === tabGroup.toLowerCase();
      if (!groupMatch) return false;
      if (!q) return true;
      return m.trigger.toLowerCase().includes(q) || m.body.toLowerCase().includes(q);
    });
  }, [macros, search, tabGroup]);

  useEffect(() => {
    if (selectedId === null && filtered.length > 0) {
      selectMacro(filtered[0]);
    }
  }, [filtered, selectedId]);

  function selectMacro(m: MacroRow) {
    setSelectedId(m.id);
    setTrigger(m.trigger);
    setBody(m.body);
    setGroup(m.group || "Chat");
    setExpandOn(m.expand_on);
    setTryInput("");
    setTryNotice("");
  }

  function startNewMacro() {
    setSelectedId(-1);
    setTrigger("");
    setBody("");
    setGroup(tabGroup === "All" ? "Chat" : tabGroup);
    setExpandOn("space");
    setTryInput("");
    setTryNotice("");
  }

  const trimmedTrigger = trigger.trim();
  const isDuplicateTrigger = useMemo(() => {
    if (!trimmedTrigger) return false;
    return macros.some(
      (m) => m.id !== selectedId && m.trigger.toLowerCase() === trimmedTrigger.toLowerCase()
    );
  }, [macros, selectedId, trimmedTrigger]);

  const isShortTrigger = trimmedTrigger.length > 0 && trimmedTrigger.length <= 2;

  useEffect(() => {
    if (!trimmedTrigger && !body) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    void previewMacro(trimmedTrigger || "omw", body, expandOn).then((res) => {
      if (!cancelled) setPreview(res);
    });
    return () => {
      cancelled = true;
    };
  }, [trimmedTrigger, body, expandOn, previewMacro]);

  function insertChip(chip: string) {
    const el = bodyRef.current;
    if (!el) {
      setBody((prev) => prev + chip);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = body.slice(0, start) + chip + body.slice(end);
    setBody(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + chip.length;
      el.setSelectionRange(pos, pos);
    });
  }

  async function handleSave() {
    if (!trimmedTrigger) {
      pushToast({ message: "Trigger cannot be empty." });
      return;
    }
    const saved = await upsertMacro({
      id: selectedId !== null && selectedId > 0 ? selectedId : null,
      trigger: trimmedTrigger,
      body,
      group,
      expand_on: expandOn,
    });
    if (saved) {
      setSelectedId(saved.id);
      pushToast({ message: `Saved macro "${saved.trigger}"` });
    }
  }

  async function handleDelete() {
    if (selectedId === null || selectedId <= 0) return;
    const deleted = macros.find((m) => m.id === selectedId);
    if (!deleted) return;
    await deleteMacro(deleted.id);
    setSelectedId(null);
    pushToast({
      message: `Deleted "${deleted.trigger}"`,
      actionLabel: "Undo",
      onAction: () => {
        void upsertMacro({
          id: null,
          trigger: deleted.trigger,
          body: deleted.body,
          group: deleted.group,
          expand_on: deleted.expand_on,
        }).then((restored) => {
          if (restored) selectMacro(restored);
        });
      },
    });
  }

  async function handleTryInput(nextValue: string, triggerModeCheck: ExpandOn | null) {
    setTryInput(nextValue);
    if (!trimmedTrigger) return;

    const lowerTrig = trimmedTrigger.toLowerCase();
    if (expandOn === "instantly" && nextValue.toLowerCase().endsWith(lowerTrig)) {
      const typedSlice = nextValue.slice(nextValue.length - trimmedTrigger.length);
      const rendered = await previewMacro(typedSlice, body, "instantly");
      setTryInput(nextValue.slice(0, nextValue.length - trimmedTrigger.length) + rendered.rendered);
      setTryNotice("Expanded instantly");
      return;
    }

    if (
      triggerModeCheck === "space" &&
      expandOn === "space" &&
      nextValue.endsWith(" ")
    ) {
      const withoutSpace = nextValue.slice(0, -1);
      const words = withoutSpace.split(/\s+/);
      const lastWord = words[words.length - 1] ?? "";
      if (lastWord.toLowerCase() === lowerTrig) {
        const rendered = await previewMacro(lastWord, body, "space");
        const prefix = withoutSpace.slice(0, withoutSpace.length - lastWord.length);
        setTryInput(prefix + rendered.rendered);
        setTryNotice("Expanded on Space");
      }
    }
  }

  return (
    <div className="page active wide">
      <header className="page-header">
        <div>
          <h1 className="page-title">Text macros</h1>
          <p className="page-subtitle">
            Type a short trigger to expand snippets with case adaptation, variables, and caret placement.
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {!license.active && (
            <span className="badge tnum" title="Core Free tier includes 20 custom macros">
              {macros.length} / 20 free
            </span>
          )}
          <button
            type="button"
            className="btn"
            aria-expanded={showPacks}
            onClick={() => setShowPacks((v) => !v)}
          >
            Starter packs
          </button>
          <button type="button" className="btn primary" onClick={startNewMacro}>
            + New macro
          </button>
        </div>
      </header>

      <AnimatePresence>
        {showPacks && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.32, 0.72, 0, 1] }}
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
              gap: 10,
              marginBottom: 14,
              padding: 12,
              borderRadius: 12,
              border: "1px solid var(--border)",
              background: "var(--surface-elevated)",
            }}
          >
            {STARTER_PACKS.map((pack) => (
              <div
                key={pack.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: "8px 10px",
                  borderRadius: 9,
                  border: "1px solid var(--border)",
                  background: "var(--surface)",
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{pack.name}</div>
                  <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{pack.summary}</div>
                </div>
                <button
                  type="button"
                  className="btn primary"
                  style={{ height: 30, padding: "0 10px", fontSize: 12 }}
                  onClick={() => void installStarterPack(pack.id)}
                >
                  + Add
                </button>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="macro-split">
        {/* Left column: 310px master list */}
        <section className="macro-list-pane" aria-label="Macro list">
          <div className="macro-search-bar">
            <SearchIcon size={14} />
            <input
              type="text"
              className="macro-search-input"
              placeholder="Search triggers or text..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="macro-tabs" role="tablist" aria-label="Macro groups">
            {GROUPS.map((g) => {
              const selected = g === tabGroup;
              return (
                <button
                  key={g}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className="macro-tab"
                  onClick={() => setTabGroup(g)}
                >
                  {g}
                  {selected && (
                    <motion.span
                      layoutId="macro-group-bar"
                      className="macro-tab-bar"
                      transition={{ type: "spring", stiffness: 500, damping: 36 }}
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="list">
            <AnimatePresence initial={false}>
              {filtered.map((m) => (
                <motion.button
                  key={m.id}
                  layout
                  type="button"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  className="list-row"
                  data-selected={m.id === selectedId}
                  onClick={() => selectMacro(m)}
                >
                  <div className="list-row-top">
                    <span className="list-row-trigger">{m.trigger}</span>
                    <span className="badge tnum">{m.use_count} uses</span>
                  </div>
                  <div className="list-row-preview">{m.body || "(empty replacement)"}</div>
                </motion.button>
              ))}
            </AnimatePresence>

            {filtered.length === 0 && (
              <div style={{ padding: 18, color: "var(--muted)", fontSize: 13 }}>
                No macros match. Click <strong>+ New macro</strong> to create one.
              </div>
            )}
          </div>
        </section>

        {/* Right column: detail editor */}
        <section key={selectedId ?? "empty"} className="editor" aria-label="Macro editor">
          <div className="trigger-hero-row">
            <input
              type="text"
              className="trigger-hero-input"
              aria-label="Macro trigger"
              placeholder="trigger (e.g. omw)"
              value={trigger}
              onChange={(e) => setTrigger(e.target.value)}
            />
            <select
              className="select-input"
              style={{ width: 120 }}
              aria-label="Macro group"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
            >
              {GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            {selectedId !== null && selectedId > 0 && (
              <button type="button" className="btn danger" onClick={() => void handleDelete()}>
                Delete
              </button>
            )}
            <button type="button" className="btn primary" onClick={() => void handleSave()}>
              Save macro
            </button>
          </div>

          {isDuplicateTrigger && (
            <div className="warn-banner" role="alert">
              Trigger <code>{trimmedTrigger}</code> already exists. Saving will overwrite the duplicate trigger.
            </div>
          )}

          {isShortTrigger && (
            <div className="warn-banner" role="note">
              Triggers of 2 characters or fewer can fire unexpectedly during normal typing; <strong>Space</strong> or <strong>Tab</strong> is recommended.
            </div>
          )}

          <div>
            <div className="row-title" style={{ marginBottom: 8 }}>
              Replace with
            </div>
            <textarea
              ref={bodyRef}
              className="text-area"
              aria-label="Replacement text"
              placeholder="Write replacement text or insert variables below..."
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <div className="chip-row" style={{ marginTop: 10 }}>
              {VARIABLE_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  className="var-chip"
                  onClick={() => insertChip(chip)}
                >
                  {chip === "{{custom}}" ? "+ {{custom}}" : chip}
                </button>
              ))}
            </div>
          </div>

          <div className="settings-group">
            <div className="settings-row">
              <div className="row-copy">
                <div className="row-title">Expand on</div>
                <div className="row-desc">
                  Space keeps normal typing safe; Instantly expands as soon as the trigger completes.
                </div>
              </div>
              <Segmented<ExpandOn>
                id="macro-expand-on"
                ariaLabel="Expand on trigger mode"
                value={expandOn}
                options={[
                  { value: "space", label: "Space" },
                  { value: "tab", label: "Tab" },
                  { value: "instantly", label: "Instantly" },
                ]}
                onChange={setExpandOn}
              />
            </div>
          </div>

          <div className="preview-card">
            <div className="preview-row">
              <div className="preview-label">You type</div>
              <div className="mono" style={{ fontSize: 13 }}>
                {trimmedTrigger || "omw"}
                {expandOn === "space" ? " + Space" : expandOn === "tab" ? " + Tab" : " (instantly)"}
              </div>
            </div>
            <div className="preview-row">
              <div className="preview-label">You get</div>
              <div>
                <div className="preview-output">
                  {preview
                    ? preview.needs_prompt
                      ? `Prompts for: ${preview.fields.join(", ")}`
                      : preview.rendered
                    : "Preview appears as you edit."}
                </div>
                {preview?.uses_clipboard_paste && (
                  <span className="badge accent" style={{ marginTop: 6 }}>
                    Collective clipboard paste + restore
                  </span>
                )}
              </div>
            </div>
          </div>

          <div>
            <div className="row-title" style={{ marginBottom: 6 }}>
              Try it
            </div>
            <input
              type="text"
              className="text-input"
              placeholder={
                expandOn === "tab"
                  ? `Type "${trimmedTrigger || "omw"}" then press Tab`
                  : expandOn === "space"
                    ? `Type "${trimmedTrigger || "omw"}" then press Space`
                    : `Type "${trimmedTrigger || "omw"}"`
              }
              value={tryInput}
              onChange={(e) => void handleTryInput(e.target.value, e.target.value.endsWith(" ") ? "space" : null)}
              onKeyDown={async (e) => {
                if (e.key === "Tab" && expandOn === "tab" && trimmedTrigger) {
                  e.preventDefault();
                  const words = tryInput.trimEnd().split(/\s+/);
                  const lastWord = words[words.length - 1] ?? "";
                  if (lastWord.toLowerCase() === trimmedTrigger.toLowerCase()) {
                    const rendered = await previewMacro(lastWord, body, "tab");
                    const prefix = tryInput.slice(0, tryInput.length - lastWord.length);
                    setTryInput(prefix + rendered.rendered);
                    setTryNotice("Expanded on Tab");
                  }
                }
              }}
            />
            {tryNotice && (
              <div className="row-desc" style={{ marginTop: 6 }}>
                {tryNotice}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
