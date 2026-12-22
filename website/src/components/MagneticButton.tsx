import { motion, useMotionValue, useSpring } from "motion/react";
import { useRef } from "react";

interface MagneticButtonProps {
  className?: string;
  onClick?: () => void;
  children: React.ReactNode;
}

/**
 * Subtle magnetic button: the container leans toward the cursor while the label
 * shifts slightly further for gentle depth. Respects `prefers-reduced-motion`.
 */
export function MagneticButton({ className, onClick, children }: MagneticButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const bx = useMotionValue(0);
  const by = useMotionValue(0);
  const lx = useMotionValue(0);
  const ly = useMotionValue(0);

  const spring = { stiffness: 320, damping: 24, mass: 0.35 };
  const sbx = useSpring(bx, spring);
  const sby = useSpring(by, spring);
  const slx = useSpring(lx, spring);
  const sly = useSpring(ly, spring);

  function handleMove(e: React.PointerEvent<HTMLButtonElement>) {
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const relX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    const relY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    bx.set(relX * 4);
    by.set(relY * 3);
    lx.set(relX * 2.5);
    ly.set(relY * 1.8);
  }

  function handleLeave() {
    bx.set(0);
    by.set(0);
    lx.set(0);
    ly.set(0);
  }

  return (
    <motion.button
      ref={ref}
      type="button"
      className={className}
      style={{ x: sbx, y: sby }}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      onClick={onClick}
    >
      <motion.span
        style={{
          x: slx,
          y: sly,
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        {children}
      </motion.span>
    </motion.button>
  );
}
