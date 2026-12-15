import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

interface FlightCoords {
  startX: number;
  startY: number;
  ctrlX: number;
  ctrlY: number;
  endX: number;
  endY: number;
}

const STAR_POINTS = [
  { x: 46, y: 26, r: 1.4 },
  { x: 96, y: 18, r: 1.8 },
  { x: 148, y: 34, r: 1.2 },
  { x: 214, y: 20, r: 1.6 },
  { x: 268, y: 38, r: 1.3 },
  { x: 318, y: 22, r: 1.9 },
  { x: 368, y: 30, r: 1.4 },
  { x: 412, y: 18, r: 1.5 },
  { x: 74, y: 54, r: 1.2 },
  { x: 386, y: 60, r: 1.6 },
];

export function OfflineSceneCard() {
  const prefersReduced = useReducedMotion();
  const [isOffline, setIsOffline] = useState(false);
  const [phase, setPhase] = useState<"online" | "collapsing" | "offline" | "booting">("online");
  const [lit, setLit] = useState(0);
  const [flight, setFlight] = useState<FlightCoords | null>(null);
  const [dotPos, setDotPos] = useState<{ x: number; y: number; scale: number; opacity: number } | null>(
    null
  );

  const cardRef = useRef<HTMLDivElement>(null);
  const powerBtnRef = useRef<HTMLButtonElement>(null);
  const crtCenterRef = useRef<SVGCircleElement>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  function triggerPowerToggle() {
    if (phase === "collapsing" || phase === "booting") return;

    if (!isOffline) {
      setIsOffline(true);
      if (prefersReduced) {
        setPhase("offline");
        setLit(0.65);
        window.setTimeout(() => setLit(0), 600);
        return;
      }

      setPhase("collapsing");

      // Measure CRT center -> power-o center relative to card container for exact Bezier flight.
      const cardRect = cardRef.current?.getBoundingClientRect();
      const powerRect = powerBtnRef.current?.getBoundingClientRect();
      const crtRect = crtCenterRef.current?.getBoundingClientRect();

      window.setTimeout(() => {
        setPhase("offline");

        if (cardRect && powerRect && crtRect) {
          const startX = crtRect.left + crtRect.width / 2 - cardRect.left;
          const startY = crtRect.top + crtRect.height / 2 - cardRect.top;
          const endX = powerRect.left + 13 - cardRect.left;
          const endY = powerRect.top + powerRect.height / 2 - cardRect.top;
          const ctrlX = (startX + endX) * 0.45 - 32;
          const ctrlY = Math.min(startY, endY) - 48;

          const f: FlightCoords = { startX, startY, ctrlX, ctrlY, endX, endY };
          setFlight(f);

          const duration = 740;
          const startedAt = performance.now();

          const step = (now: number) => {
            const raw = Math.min(1, (now - startedAt) / duration);
            // Cubic in-out ease
            const t = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
            const inv = 1 - t;
            const x = inv * inv * f.startX + 2 * inv * t * f.ctrlX + t * t * f.endX;
            const y = inv * inv * f.startY + 2 * inv * t * f.ctrlY + t * t * f.endY;
            const scale = 0.9 + Math.sin(Math.PI * t) * 0.95;
            const opacity = raw > 0.88 ? Math.max(0, (1 - raw) / 0.12) : 1;

            setDotPos({ x, y, scale, opacity });

            if (raw < 1) {
              rafRef.current = requestAnimationFrame(step);
            } else {
              setDotPos(null);
              setFlight(null);
              // Glow --lit from 0.9 to 0 over 900ms on landing.
              const glowStart = performance.now();
              const fadeGlow = (gNow: number) => {
                const gt = Math.min(1, (gNow - glowStart) / 900);
                setLit(Number((0.9 * (1 - gt)).toFixed(3)));
                if (gt < 1) {
                  rafRef.current = requestAnimationFrame(fadeGlow);
                } else {
                  setLit(0);
                }
              };
              rafRef.current = requestAnimationFrame(fadeGlow);
            }
          };

          rafRef.current = requestAnimationFrame(step);
        }
      }, 240);
    } else {
      setIsOffline(false);
      setLit(0);
      if (prefersReduced) {
        setPhase("online");
        return;
      }
      setPhase("booting");
      window.setTimeout(() => {
        setPhase("online");
      }, 420);
    }
  }

  return (
    <div
      ref={cardRef}
      className={`offline-scene-card ${isOffline ? "is-night" : "is-day"}`}
      data-phase={phase}
      style={{ "--lit": String(lit) } as React.CSSProperties}
    >
      <div className="offline-scene-copy">
        <div className="offline-scene-eyebrow">Interactive proof of concept</div>
        <div className="offline-wordmark-row">
          <button
            ref={powerBtnRef}
            type="button"
            className="power-o-btn display"
            aria-pressed={isOffline}
            aria-label={isOffline ? "Switch footer scene back online" : "Switch footer scene offline"}
            onClick={triggerPowerToggle}
          >
            <svg
              className="power-o-svg"
              viewBox="0 0 50 62"
              width="28"
              height="34"
              fill="none"
              aria-hidden="true"
            >
              <circle
                cx="25"
                cy="34"
                r="20"
                className="power-o-halo"
              />
              <path
                d="M14.2 22.6 A19 19 0 1 0 35.8 22.6"
                stroke="currentColor"
                strokeWidth="4.6"
                strokeLinecap="round"
              />
              <path
                d="M25 6.5 V33"
                stroke="currentColor"
                strokeWidth="4.6"
                strokeLinecap="round"
              />
            </svg>
            <span>ffline</span>
          </button>
          <span className="kbd-chip" style={{ alignSelf: "center" }}>
            {isOffline ? "Offline verified" : "Click \u201co\u201d to power down"}
          </span>
        </div>

        <p className="offline-scene-desc" role="status" aria-live="polite">
          {isOffline
            ? "Screen off, zero connections open. All typing corrections and shortcuts stay strictly on your own disk."
            : "Click the power symbol to collapse the display and watch Replacer run calmly offline with zero network calls."}
        </p>
      </div>

      <div className="offline-crt-stage" aria-hidden="true">
        <svg
          className="offline-crt-svg"
          viewBox="0 0 460 210"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="crtSkyDay" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#d8ebe2" />
              <stop offset="100%" stopColor="#eef4f0" />
            </linearGradient>
            <linearGradient id="crtSkyNight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0d151b" />
              <stop offset="100%" stopColor="#162226" />
            </linearGradient>
            <clipPath id="crtGlassClip">
              <rect x="195" y="72" width="70" height="52" rx="6" />
            </clipPath>
          </defs>

          {/* Sky backdrop */}
          <rect
            x="0"
            y="0"
            width="460"
            height="210"
            rx="10"
            fill={isOffline ? "url(#crtSkyNight)" : "url(#crtSkyDay)"}
            style={{ transition: "fill 0.65s ease" }}
          />

          {/* Stars on night */}
          <g style={{ opacity: isOffline ? 0.9 : 0, transition: "opacity 0.6s ease" }}>
            {STAR_POINTS.map((st, idx) => (
              <circle key={idx} cx={st.x} cy={st.y} r={st.r} fill="#eef4f1" />
            ))}
          </g>

          {/* Hill */}
          <path
            d="M0 170 Q 160 128 310 156 T 460 148 L 460 210 L 0 210 Z"
            fill={isOffline ? "#152620" : "#276651"}
            style={{ transition: "fill 0.65s ease" }}
          />
          <path
            d="M0 186 Q 220 154 460 182 L 460 210 L 0 210 Z"
            fill={isOffline ? "#101c18" : "#1d5c48"}
            style={{ transition: "fill 0.65s ease" }}
          />

          {/* Vintage compact all-in-one computer chassis (no brand mark) */}
          <g transform="translate(0, 0)">
            {/* Base pedestal */}
            <rect
              x="184"
              y="152"
              width="92"
              height="11"
              rx="3"
              fill={isOffline ? "#6d6a62" : "#cfc7b4"}
            />
            {/* Main beige body */}
            <rect
              x="176"
              y="56"
              width="108"
              height="99"
              rx="10"
              fill={isOffline ? "#827e74" : "#e9e2d0"}
              stroke={isOffline ? "#5a5851" : "#c7bea8"}
              strokeWidth="1.5"
            />
            {/* Bezel recess */}
            <rect
              x="187"
              y="66"
              width="86"
              height="64"
              rx="8"
              fill={isOffline ? "#5e5b54" : "#d8d0bc"}
            />
            {/* Glossy dark CRT glass */}
            <rect
              x="195"
              y="72"
              width="70"
              height="52"
              rx="6"
              fill="#0f1514"
            />

            {/* Screen contents clipped cleanly inside glass */}
            <g clipPath="url(#crtGlassClip)">
              {phase === "online" && (
                <g>
                  {/* Warm minimalist color bars */}
                  <rect x="195" y="72" width="14" height="52" fill="#2c6f59" opacity="0.82" />
                  <rect x="209" y="72" width="14" height="52" fill="#599a83" opacity="0.78" />
                  <rect x="223" y="72" width="14" height="52" fill="#dfeae4" opacity="0.85" />
                  <rect x="237" y="72" width="14" height="52" fill="#a88dc4" opacity="0.65" />
                  <rect x="251" y="72" width="14" height="52" fill="#504968" opacity="0.75" />
                  {/* Scanline sweep */}
                  <rect
                    x="195"
                    y="72"
                    width="70"
                    height="12"
                    fill="#ffffff"
                    opacity="0.16"
                    className="crt-scanline"
                  />
                </g>
              )}

              {(phase === "collapsing" || phase === "booting") && (
                <motion.rect
                  x="197"
                  y="96"
                  width="66"
                  height="4"
                  rx="2"
                  fill="#ffffff"
                  initial={{ scaleY: phase === "collapsing" ? 8 : 0.4, opacity: 0.9 }}
                  animate={{
                    scaleY: phase === "collapsing" ? 0.3 : 8,
                    scaleX: phase === "collapsing" ? 0.12 : 1,
                    opacity: phase === "collapsing" ? 1 : 0.8,
                  }}
                  transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
                />
              )}

              {/* Faint center point reference used for dot launch coordinates */}
              <circle
                ref={crtCenterRef}
                cx="230"
                cy="98"
                r={phase === "offline" && !flight ? 1.6 : 0.1}
                fill="#e2f2eb"
                opacity={phase === "offline" && !flight ? 0.45 : 0}
              />
            </g>

            {/* Drive slot & tiny power LED */}
            <rect
              x="220"
              y="139"
              width="38"
              height="3.5"
              rx="1.5"
              fill={isOffline ? "#45433e" : "#aca38e"}
            />
            <circle
              cx="198"
              cy="141"
              r="2.2"
              fill={isOffline ? "#474540" : "#1d5c48"}
            />
          </g>
        </svg>
      </div>

      {/* Flying quadratic Bezier point of light from CRT center into power-o */}
      {dotPos && (
        <div
          className="crt-flying-dot"
          aria-hidden="true"
          style={{
            transform: `translate3d(${dotPos.x}px, ${dotPos.y}px, 0) scale(${dotPos.scale})`,
            opacity: dotPos.opacity,
          }}
        />
      )}
    </div>
  );
}
