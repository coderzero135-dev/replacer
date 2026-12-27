import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { ClientOs, getOsCopy } from "../data/platform";

interface ReelSegment {
  text: string;
  fixed?: boolean;
}

interface ReelFrame {
  segments: ReelSegment[];
  note: string;
  badge?: string;
  activeKey?: string;
  showPill?: boolean;
  pillHighlight?: boolean;
  waitMs: number;
}

const HERO_FRAMES: ReelFrame[] = [
  { segments: [{ text: "T" }], activeKey: "T", note: "Typing normally…", waitMs: 260 },
  { segments: [{ text: "TH" }], activeKey: "H", note: "Typing normally…", waitMs: 240 },
  { segments: [{ text: "THi" }], activeKey: "I", note: "Typing normally…", waitMs: 240 },
  { segments: [{ text: "THis" }], activeKey: "S", note: "Double initial capital spotted", waitMs: 900 },
  { segments: [{ text: "This", fixed: true }, { text: " " }], activeKey: "Space", badge: "THis -> This", note: "Repaired two initial capitals", waitMs: 1400 },
  { segments: [{ text: "This", fixed: true }, { text: " release is def" }], activeKey: "F", note: "Typing normally…", waitMs: 320 },
  { segments: [{ text: "This", fixed: true }, { text: " release is defin" }], activeKey: "N", note: "Typing normally…", waitMs: 240 },
  { segments: [{ text: "This", fixed: true }, { text: " release is defina" }], activeKey: "A", note: "Typing normally…", waitMs: 240 },
  { segments: [{ text: "This", fixed: true }, { text: " release is definat" }], activeKey: "T", note: "Typing normally…", waitMs: 220 },
  { segments: [{ text: "This", fixed: true }, { text: " release is definite" }], activeKey: "E", note: "Typing normally…", waitMs: 220 },
  { segments: [{ text: "This", fixed: true }, { text: " release is definately" }], activeKey: "Y", note: "Typo spotted on Space…", waitMs: 900 },
  {
    segments: [
      { text: "This", fixed: true },
      { text: " release is " },
      { text: "definitely", fixed: true },
      { text: " " },
    ],
    activeKey: "Space",
    badge: "definately -> definitely",
    note: "Corrected locally",
    waitMs: 1500,
  },
  {
    segments: [
      { text: "This", fixed: true },
      { text: " release is " },
      { text: "definitely", fixed: true },
      { text: " — omw" },
    ],
    activeKey: "W",
    note: "Shortcut trigger ready (Space expands)",
    waitMs: 1000,
  },
  {
    segments: [
      { text: "This", fixed: true },
      { text: " release is " },
      { text: "definitely", fixed: true },
      { text: " — " },
      { text: "on my way", fixed: true },
      { text: " " },
    ],
    activeKey: "Space",
    badge: "omw + Space",
    note: "Expanded shortcut inside active app",
    waitMs: 1500,
  },
  {
    segments: [
      { text: "This", fixed: true },
      { text: " release is " },
      { text: "definitely", fixed: true },
      { text: " — " },
      { text: "on my way", fixed: true },
      { text: " to send tomo" },
    ],
    activeKey: "O",
    showPill: true,
    note: "Cursor pill offers completions without taking focus",
    waitMs: 1500,
  },
  {
    segments: [
      { text: "This", fixed: true },
      { text: " release is " },
      { text: "definitely", fixed: true },
      { text: " — " },
      { text: "on my way", fixed: true },
      { text: " to send tomo" },
    ],
    activeKey: "Tab",
    showPill: true,
    pillHighlight: true,
    badge: "Tab accepted",
    note: "Press Tab to accept the top word",
    waitMs: 900,
  },
  {
    segments: [
      { text: "This", fixed: true },
      { text: " release is " },
      { text: "definitely", fixed: true },
      { text: " — " },
      { text: "on my way", fixed: true },
      { text: " to send " },
      { text: "tomorrow", fixed: true },
      { text: " " },
    ],
    showPill: false,
    badge: "Completed",
    note: "All local · press Backspace within 2s to undo any edit",
    waitMs: 3500,
  },
];

const REEL_KEYCAPS = ["T", "H", "I", "S", "O", "W", "Space", "Tab"] as const;

export function LiveTypingReel({ os = "windows" }: { os?: ClientOs }) {
  const osCopy = getOsCopy(os);
  const prefersReduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const [frameIdx, setFrameIdx] = useState(prefersReduced ? HERO_FRAMES.length - 1 : 0);

  useEffect(() => {
    if (prefersReduced || paused) return;
    const current = HERO_FRAMES[frameIdx] ?? HERO_FRAMES[0];
    const timer = window.setTimeout(() => {
      setFrameIdx((prev) => (prev + 1) % HERO_FRAMES.length);
    }, current.waitMs);
    return () => window.clearTimeout(timer);
  }, [frameIdx, paused, prefersReduced]);

  const frame = HERO_FRAMES[prefersReduced ? HERO_FRAMES.length - 1 : frameIdx] ?? HERO_FRAMES[0];

  return (
    <div className="hero-composer-box">
      <div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            marginBottom: 12,
            minHeight: 32,
            flexWrap: "wrap",
          }}
        >
          <span className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>
            {frame.note}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {frame.badge && <span className="badge-tag">{frame.badge}</span>}
            {!prefersReduced && (
              <button
                type="button"
                className="pg-chip-btn"
                onClick={() => setPaused((p) => !p)}
                aria-pressed={paused}
                aria-label={paused ? "Play typing simulation" : "Pause typing simulation"}
              >
                {paused ? "Play" : "Pause"}
              </button>
            )}
          </div>
        </div>

        <div className="hero-composer-line">
          {frame.segments.map((seg, i) =>
            seg.fixed ? (
              <span key={`${i}-${seg.text}`} className="hero-fixed-chip">
                {seg.text}
              </span>
            ) : (
              <span key={`${i}-${seg.text}`}>{seg.text}</span>
            )
          )}
          <span className="typing-caret" aria-hidden="true" />
        </div>
      </div>

      <div style={{ minHeight: 64, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
        <AnimatePresence mode="wait">
          {frame.showPill ? (
            <motion.div
              key="pill-visible"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 2 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            >
              <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8 }}>
                Suggestion pill (non-focusing)
              </div>
              <div className="mini-pill">
                <span
                  className="mini-pill-chip top"
                  style={
                    frame.pillHighlight
                      ? { background: "var(--action-primary-hover)", borderColor: "var(--border-action-primary)" }
                      : undefined
                  }
                >
                  <span>tomorrow</span>
                  <span className="kbd-chip">Tab</span>
                </span>
                <span className="mini-pill-chip">
                  <span>tonight</span>
                  <span className="kbd-chip">{osCopy.altKey}+2</span>
                </span>
                <span className="mini-pill-chip">
                  <span>today</span>
                  <span className="kbd-chip">{osCopy.altKey}+3</span>
                </span>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="pill-idle"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
                fontSize: 12.5,
                color: "var(--muted)",
              }}
            >
              <div className="keycap-strip" aria-hidden="true">
                {REEL_KEYCAPS.map((key) => {
                  const pressed = frame.activeKey === key;
                  return (
                    <span
                      key={key}
                      className={`tactile-keycap${pressed ? " is-pressed" : ""}`}
                    >
                      {key}
                    </span>
                  );
                })}
              </div>
              <span>
                <span className="mono" style={{ opacity: 0.72 }}>THis</span>
                {" -> "}
                <span className="mono" style={{ color: "var(--accent)" }}>This</span>
                {"  ·  "}
                <span className="mono" style={{ opacity: 0.72 }}>definately</span>
                {"  ·  "}
                <span className="mono" style={{ opacity: 0.72 }}>omw + Space</span>
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
