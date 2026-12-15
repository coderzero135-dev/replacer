import { HTMLAttributes, useRef } from "react";

interface SpotlightCardProps extends HTMLAttributes<HTMLElement> {
  as?: "article" | "div" | "aside";
  className?: string;
}

/**
 * Tactile pointer-tracked surface highlight adapted from React Bits' SpotlightCard.
 * Disabled automatically on touch/coarse pointers and under prefers-reduced-motion.
 */
export function SpotlightCard({
  as = "article",
  className = "",
  onMouseMove,
  children,
  ...rest
}: SpotlightCardProps) {
  const ref = useRef<HTMLElement>(null);

  function handleMove(e: React.MouseEvent<HTMLElement>) {
    const el = ref.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      el.style.setProperty("--spot-x", `${e.clientX - rect.left}px`);
      el.style.setProperty("--spot-y", `${e.clientY - rect.top}px`);
    }
    onMouseMove?.(e);
  }

  const Tag = as as any;
  return (
    <Tag
      ref={ref}
      className={`surface-card spotlight-card ${className}`.trim()}
      onMouseMove={handleMove}
      {...rest}
    >
      {children}
    </Tag>
  );
}
