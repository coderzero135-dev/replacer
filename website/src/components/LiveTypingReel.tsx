import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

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
  { segments: [{ text: "T" }], activeKey: "T", note: "Typing normally…", waitMs: 120 },
  { segments: [{ text: "TH" }], activeKey: "H", note: "Typing normally…", waitMs: 110 },
  { segments: [{ text: "THi" }], activeKey: "I", note: "Typing normally…", waitMs: 100 },
  { segments: [{ text: "THis" }], activeKey: "S", note: "Oops — double capital detected", waitMs: 320 },
  { segments: [{ text: "This ", fixed: true }], activeKey: "Space", badge: "THis -> This", note: "Fixed two initial capitals automatically", waitMs: 420 },
  { segments: [{ text: "This ", fixed: true }, { text: "release is def" }], activeKey: "F", note: "Typing normally…", waitMs: 180 },
  { segments: [{ text: "This ", fixed: true }, { text: "release is defin" }], activeKey: "N", note: "Typing normally…", waitMs: 110 },
  { segments: [{ text: "This ", fixed: true }, { text: "release is defina" }], activeKey: "A", note: "Typing normally…", waitMs: 100 },
  { segments: [{ text: "This ", fixed: true }, { text: "release is definat" }], activeKey: "T", note: "Typing normally…", waitMs: 90 },
  { segments: [{ text: "This ", fixed: true }, { text: "release is definite" }], activeKey: "E", note: "Typing normally…", waitMs: 90 },
  { segments: [{ text: "This ", fixed: true }, { text: "release is definately" }], activeKey: "Y", note: "Typo spotted on Space…", waitMs: 320 },
  {
    segments: [
      { text: "This", fixed: true },
      { text: " release is " },
      { text: "definitely", fixed: true },
      { text: " " },
    ],
    activeKey: "Space",
    badge: "definately -> definitely",
    note: "Fixed from offline 82k-word dictionary",
    waitMs: 460,
  },
  {
    segments: [
      { text: "This", fixed: true },
      { text: " release is " },
      { text: "definitely", fixed: true },
      { text: " — omw" },
    ],
    activeKey: "W",
    note: "Macro trigger ready (press Space)…",
    waitMs: 360,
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
    note: "Expanded shortcut in any app",
    waitMs: 460,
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
    note: "Cursor pill offers completions (never steals focus)",
    waitMs: 640,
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
    note: "Press Tab to accept top suggestion…",
    waitMs: 360,
  },
  {
    segments: [
      { text: "This", fixed: true },
      { text: " release is " },
      { text: "definitely", fixed: true },
      { text: " — " },
      { text: "on my way", fixed: true },
      { text: " to send " },
      { text: "tomorrow ", fixed: true },
    ],
    showPill: false,
    badge: "Completed",
    note: "All local · zero typing lag · Press Backspace within 2s to undo any fix",
    waitMs: 2100,
  },
];

const REEL_KEYCAPS = ["T", "H", "I", "S", "O", "W", "Space", "Tab"] as const;

export function LiveTypingReel() {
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
            marginBottom: 10,
            flexWrap: "wrap",
          }}
        >
          <span style={{ fontSize: 12, color: "var(--muted)" }}>
            Live simulation · While typing across any app:
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {frame.badge && (
              <motion.span
                key={frame.badge}
                initial={{ opacity: 0, y: 3, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.18, ease: [0.32, 0.72, 0, 1] }}
                className="vf-badge"
                style={{ fontSize: 11 }}
              >
                {frame.badge}
              </motion.span>
            )}
            <button
              type="button"
              className="pg-chip-btn"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? "Play typing demo" : "Pause typing demo"}
            >
              {paused ? "Play" : "Pause"}
            </button>
          </div>
        </div>

        <div className="hero-composer-line" style={{ minHeight: 54 }}>
          {frame.segments.map((seg, i) =>
            seg.fixed ? (
              <motion.span
                key={`${i}-${seg.text}`}
                initial={{ opacity: 0.7, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
                className="hero-fixed-chip"
              >
                {seg.text}
              </motion.span>
            ) : (
              <span key={`${i}-${seg.text}`}>{seg.text}</span>
            )
          )}
          <span className="typing-caret" aria-hidden="true" />
        </div>

        <div className="mono" style={{ marginTop: 10, fontSize: 12, color: "var(--muted)" }}>
          {frame.note}
        </div>
      </div>

      <div style={{ minHeight: 62, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
        <AnimatePresence mode="wait">
          {frame.showPill ? (
            <motion.div
              key="pill-visible"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 2 }}
              transition={{ duration: 0.15, ease: [0.32, 0.72, 0, 1] }}
            >
              <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 6 }}>
                Caret suggestion pill (never steals focus)
              </div>
              <div className="mini-pill">
                <span
                  className="mini-pill-chip top"
                  style={
                    frame.pillHighlight
                      ? { transform: "scale(1.04)", boxShadow: "0 0 0 2px var(--accent-glow)" }
                      : undefined
                  }
                >
                  <span>tomorrow</span>
                  <span className="kbd-chip">Tab</span>
                </span>
                <span className="mini-pill-chip">
                  <span>tonight</span>
                  <span className="kbd-chip">Alt+2</span>
                </span>
                <span className="mini-pill-chip">
                  <span>today</span>
                  <span className="kbd-chip">Alt+3</span>
                </span>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="pill-idle"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
                fontSize: 12,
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
              <span>THis · definately · omw + Space</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
