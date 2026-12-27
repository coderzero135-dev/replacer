import { HTMLAttributes } from "react";

interface SpotlightCardProps extends HTMLAttributes<HTMLElement> {
  as?: "article" | "div" | "aside";
  className?: string;
}

/** A consistent card surface for grouped feature and workflow content. */
export function SpotlightCard({
  as = "article",
  className = "",
  children,
  ...rest
}: SpotlightCardProps) {
  const Tag = as as any;
  return (
    <Tag
      className={`surface-card spotlight-card ${className}`.trim()}
      {...rest}
    >
      {children}
    </Tag>
  );
}
