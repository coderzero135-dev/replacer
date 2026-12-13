import { listen } from "@tauri-apps/api/event";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { invokeSafe } from "../app/store";
import { AppSettings, isMacPlatform } from "../app/types";

interface SuggestionItem {
  text: string;
  source: string;
  score: number;
}

interface SuggestionsPayload {
  items: SuggestionItem[];
  caret: { x: number; y: number; width: number; height: number } | null;
}

export function CaretPillOverlay() {
  const [items, setItems] = useState<SuggestionItem[]>([]);
  const [visible, setVisible] = useState(false);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.classList.add("pill-mode");
    void invokeSafe<AppSettings>("get_settings").then((s) => {
      if (s) setSettings(s);
    });
    return () => {
      document.documentElement.classList.remove("pill-mode");
    };
  }, []);

  useEffect(() => {
    const palette = settings?.palette ?? "emerald";
    const themeMode = settings?.theme_mode ?? "system";
    const root = document.documentElement;
    root.setAttribute("data-palette", palette);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const resolved =
        themeMode === "system" ? (media.matches ? "dark" : "light") : themeMode;
      root.setAttribute("data-theme", resolved);
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [settings?.palette, settings?.theme_mode]);

  useEffect(() => {
    const autoHideMs = Math.max(1, settings?.caret_pill.auto_hide_seconds ?? 4) * 1000;
    const unlisteners: Array<() => void> = [];
    let active = true;

    async function subscribe() {
      try {
        const u1 = await listen<SuggestionsPayload>("replacer://suggestions", (ev) => {
          if (hideTimerRef.current !== null) {
            window.clearTimeout(hideTimerRef.current);
          }
          const nextItems = ev.payload.items ?? [];
          if (nextItems.length === 0 || !ev.payload.caret) {
            setVisible(false);
            setItems([]);
            return;
          }
          setItems(nextItems.slice(0, 3));
          setVisible(true);
          hideTimerRef.current = window.setTimeout(() => {
            setVisible(false);
          }, autoHideMs);
        });
        const u2 = await listen<AppSettings>("replacer://settings-changed", (ev) => {
          setSettings(ev.payload);
        });
        if (active) unlisteners.push(u1, u2);
        else {
          u1();
          u2();
        }
      } catch {
        // Standalone preview fallback
      }
    }

    void subscribe();
    return () => {
      active = false;
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      for (const u of unlisteners) u();
    };
  }, [settings?.caret_pill.auto_hide_seconds]);

  const opacity = settings?.caret_pill.opacity ?? 0.94;
  const showBadges = settings?.caret_pill.show_shortcut_badges ?? true;
  const mac = isMacPlatform();

  return (
    <div className="pill-viewport">
      <AnimatePresence>
        {visible && items.length > 0 && (
          <motion.div
            key="caret-pill"
            className="caret-pill-preview"
            style={{ opacity }}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{
              opacity: { duration: visible ? 0.15 : 0.12, ease: "easeOut" },
              y: { duration: 0.15, ease: "easeOut" },
            }}
          >
            {items.map((item, idx) => (
              <span key={`${item.text}-${idx}`} className={`pill-choice${idx === 0 ? " top" : ""}`}>
                <span>{item.text}</span>
                {showBadges && (
                  <span className="kbd-chip">
                    {idx === 0 ? "Tab" : `${mac ? "⌥" : "Alt+"}${idx + 1}`}
                  </span>
                )}
              </span>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
