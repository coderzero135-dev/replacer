import { animate } from "motion";
import { useEffect, useRef } from "react";

interface CountUpProps {
  to: number;
  decimals?: number;
}

export function CountUp({ to, decimals = 0 }: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced) {
      if (ref.current) {
        ref.current.textContent = to.toLocaleString(undefined, {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        });
      }
      return;
    }

    const controls = animate(0, to, {
      duration: 0.9,
      ease: [0.32, 0.72, 0, 1],
      onUpdate: (v) => {
        if (ref.current) {
          ref.current.textContent = v.toLocaleString(undefined, {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          });
        }
      },
    });
    return () => controls.stop();
  }, [to, decimals]);

  return (
    <span ref={ref} className="tnum">
      0
    </span>
  );
}
