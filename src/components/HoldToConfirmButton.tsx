import { useEffect, useRef, useState } from "react";

interface HoldToConfirmButtonProps {
  label: string;
  holdingLabel?: string;
  holdMs?: number;
  className?: string;
  onConfirm: () => void;
}

/**
 * Safer destructive action button: hold for `holdMs` to confirm.
 * Releasing early drains the progress fill smoothly back to 0%.
 */
export function HoldToConfirmButton({
  label,
  holdingLabel = "Keep holding…",
  holdMs = 1100,
  className = "btn danger",
  onConfirm,
}: HoldToConfirmButtonProps) {
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);
  const firedRef = useRef(false);

  const stopFrame = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  useEffect(() => stopFrame, []);

  function startHold() {
    if (holding) return;
    stopFrame();
    firedRef.current = false;
    setHolding(true);
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setProgress(1);
    }
    startRef.current = performance.now();
    const tick = (now: number) => {
      const elapsed = now - startRef.current;
      const pct = Math.min(1, elapsed / holdMs);
      setProgress(pct);
      if (pct >= 1) {
        firedRef.current = true;
        setHolding(false);
        setProgress(0);
        rafRef.current = null;
        onConfirm();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }

  function cancelHold() {
    if (!holding && progress === 0) return;
    stopFrame();
    setHolding(false);
    if (firedRef.current) return;
    // Drain smoothly back to zero.
    const from = progress;
    const drainStart = performance.now();
    const drainMs = Math.max(120, from * 280);
    const drain = (now: number) => {
      const t = Math.min(1, (now - drainStart) / drainMs);
      const next = from * (1 - t);
      setProgress(next);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(drain);
      } else {
        setProgress(0);
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(drain);
  }

  return (
    <button
      type="button"
      className={className}
      aria-label={`${label} (press and hold to confirm)`}
      style={{
        position: "relative",
        overflow: "hidden",
        userSelect: "none",
      }}
      onPointerDown={startHold}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault();
          startHold();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          cancelHold();
        }
      }}
    >
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          background: "currentColor",
          opacity: 0.16,
          transformOrigin: "left center",
          transform: `scaleX(${progress})`,
          pointerEvents: "none",
        }}
      />
      <span style={{ position: "relative", zIndex: 1 }}>
        {holding ? holdingLabel : label}
      </span>
    </button>
  );
}
