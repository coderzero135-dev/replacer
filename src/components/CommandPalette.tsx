import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useReplacerStore } from "../app/store";
import { ThemePalette } from "../app/types";
import { ALL_NAV_ITEMS } from "./FloatingSidebar";
import { SearchIcon } from "./Icons";

interface PaletteCommand {
  id: string;
  label: string;
  subtitle: string;
  run: () => void;
}

export function CommandPalette() {
  const open = useReplacerStore((s) => s.commandPaletteOpen);
  const setOpen = useReplacerStore((s) => s.setCommandPaletteOpen);
  const setActivePage = useReplacerStore((s) => s.setActivePage);
  const togglePaused = useReplacerStore((s) => s.togglePaused);
  const paused = useReplacerStore((s) => s.settings.paused);
  const setPalette = useReplacerStore((s) => s.setPalette);
  const setThemeMode = useReplacerStore((s) => s.setThemeMode);

  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onGlobalKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!open);
      } else if (e.key === "Escape" && open) {
        e.preventDefault();
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, [open, setOpen]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIdx(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const commands = useMemo<PaletteCommand[]>(() => {
    const pageCommands: PaletteCommand[] = ALL_NAV_ITEMS.map((item) => ({
      id: `page:${item.id}`,
      label: item.label,
      subtitle: `Go to ${item.section}`,
      run: () => {
        setActivePage(item.id);
        setOpen(false);
      },
    }));

    const quickCommands: PaletteCommand[] = [
      {
        id: "action:pause",
        label: paused ? "Resume Replacer engine" : "Pause Replacer engine",
        subtitle: "Global background typing state",
        run: () => {
          void togglePaused();
          setOpen(false);
        },
      },
      ...(["emerald", "midnight", "ember"] as ThemePalette[]).map((p) => ({
        id: `palette:${p}`,
        label: `Theme palette: ${p.charAt(0).toUpperCase()}${p.slice(1)}`,
        subtitle: "Switch color palette",
        run: () => {
          void setPalette(p);
          setOpen(false);
        },
      })),
      {
        id: "theme:dark",
        label: "Appearance: Dark",
        subtitle: "Switch color appearance",
        run: () => {
          void setThemeMode("dark");
          setOpen(false);
        },
      },
      {
        id: "theme:light",
        label: "Appearance: Light",
        subtitle: "Switch color appearance",
        run: () => {
          void setThemeMode("light");
          setOpen(false);
        },
      },
      {
        id: "theme:system",
        label: "Appearance: System",
        subtitle: "Follow operating system theme",
        run: () => {
          void setThemeMode("system");
          setOpen(false);
        },
      },
    ];

    const merged = [...pageCommands, ...quickCommands];
    const q = query.trim().toLowerCase();
    if (!q) return merged;
    return merged.filter(
      (c) => c.label.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q)
    );
  }, [paused, query, setActivePage, setOpen, setPalette, setThemeMode, togglePaused]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="palette-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: [0.32, 0.72, 0, 1] }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            className="palette-modal"
            initial={{ opacity: 0, y: -8, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.985 }}
            transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
          >
            <div className="palette-input-wrap">
              <SearchIcon size={15} />
              <input
                ref={inputRef}
                type="text"
                className="palette-input"
                placeholder="Jump to a page or action..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSelectedIdx((i) => (commands.length ? (i + 1) % commands.length : 0));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSelectedIdx((i) =>
                      commands.length ? (i - 1 + commands.length) % commands.length : 0
                    );
                  } else if (e.key === "Enter" && commands[selectedIdx]) {
                    e.preventDefault();
                    commands[selectedIdx].run();
                  }
                }}
              />
              <span className="kbd-chip">Esc</span>
            </div>

            <div className="palette-results" role="listbox">
              {commands.map((cmd, idx) => (
                <button
                  key={cmd.id}
                  type="button"
                  role="option"
                  aria-selected={idx === selectedIdx}
                  data-selected={idx === selectedIdx}
                  className="palette-item"
                  onClick={cmd.run}
                >
                  <div>
                    <div className="row-title">{cmd.label}</div>
                    <div className="row-desc">{cmd.subtitle}</div>
                  </div>
                  <span className="kbd-chip">Enter</span>
                </button>
              ))}
              {commands.length === 0 && (
                <div className="settings-row" style={{ color: "var(--muted)" }}>
                  No matching pages or commands.
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
