import { useEffect, useRef } from "react";

interface SeasonalAtmosphereProps {
  active: boolean;
}

interface Flake {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  driftAmp: number;
  driftFreq: number;
  phase: number;
  alpha: number;
  tint: "ice" | "gold";
}

function createFlake(width: number, height: number, scatterY: boolean): Flake {
  const layer = Math.random();
  return {
    x: Math.random() * width,
    y: scatterY ? Math.random() * height : -12,
    radius: 0.9 + layer * 1.6,
    speedY: 0.24 + layer * 0.42,
    driftAmp: 0.18 + Math.random() * 0.35,
    driftFreq: 0.008 + Math.random() * 0.012,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.09 + layer * 0.2,
    tint: Math.random() < 0.14 ? "gold" : "ice",
  };
}

/**
 * Subtle high-craft winter particle layer for Christmas season.
 * Automatically pauses when inactive, hidden, or under reduced-motion preference.
 */
export function SeasonalAtmosphere({ active }: SeasonalAtmosphereProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active || typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const count = width < 768 ? 22 : 38;
    const flakes: Flake[] = Array.from({ length: count }, () =>
      createFlake(width, height, true)
    );

    let rafId = 0;
    let tick = 0;

    const frame = () => {
      if (document.hidden) {
        rafId = window.requestAnimationFrame(frame);
        return;
      }

      tick += 1;
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        f.y += f.speedY;
        f.x += Math.sin(tick * f.driftFreq + f.phase) * f.driftAmp;

        if (f.y > height + 12) {
          flakes[i] = createFlake(width, height, false);
          continue;
        }
        if (f.x < -12) f.x = width + 12;
        if (f.x > width + 12) f.x = -12;

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
        ctx.fillStyle =
          f.tint === "gold"
            ? `rgba(229, 185, 107, ${(f.alpha * 0.9).toFixed(3)})`
            : `rgba(226, 241, 255, ${f.alpha.toFixed(3)})`;
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    window.addEventListener("resize", resize);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      ctx.clearRect(0, 0, width, height);
    };
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      className="seasonal-snow-canvas"
      aria-hidden="true"
    />
  );
}
