import { MICROSOFT_STORE_URL } from "../data/siteData";

interface MicrosoftStoreBadgeProps {
  className?: string;
}

export function MicrosoftStoreBadge({ className = "" }: MicrosoftStoreBadgeProps) {
  return (
    <a
      className={`ms-store-badge ${className}`.trim()}
      href={MICROSOFT_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Get Replacer from the Microsoft Store"
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 21 21"
        aria-hidden="true"
        className="ms-store-icon"
      >
        <rect x="1" y="1" width="9" height="9" fill="#f25022" />
        <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
        <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
        <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
      </svg>
      <span className="ms-store-text">
        <span className="ms-store-kicker">Get it from</span>
        <span className="ms-store-label">Microsoft Store</span>
      </span>
    </a>
  );
}
