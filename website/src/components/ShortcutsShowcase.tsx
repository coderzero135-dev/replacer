import { useState } from "react";

interface ShortcutDemo {
  id: string;
  context: string;
  trigger: string;
  expanded: string;
  actionLabel: string;
}

const DEMOS: ShortcutDemo[] = [
  {
    id: "chat",
    context: "Chat",
    trigger: "tks",
    expanded: "Thank you so much!",
    actionLabel: "Send",
  },
  {
    id: "reply",
    context: "Email reply",
    trigger: "fyi",
    expanded: "For your information, the latest build is ready for review.",
    actionLabel: "Reply",
  },
  {
    id: "message",
    context: "New message",
    trigger: "omw",
    expanded: "On my way there now!",
    actionLabel: "Post",
  },
];

export function ShortcutsShowcase() {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({
    chat: true,
    reply: true,
    message: true,
  });

  function toggleDemo(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <section className="section shortcuts-showcase-section" aria-label="Shortcut expansion examples">
      <div className="container">
        <div className="sc-stage">
          <div className="sc-head">
            <div>
              <h2 className="sc-title">
                Create <span>shortcuts</span> to skip repetitive typing
              </h2>
              <p className="sc-sub">
                Type 2 to 4 letters anywhere and Replacer swaps in your full reply. Click any card below to toggle it.
              </p>
            </div>
            <span className="sc-badge">WORKS IN EVERY APP</span>
          </div>

          <div className="sc-grid">
            {DEMOS.map((demo) => {
              const isExpanded = Boolean(expandedIds[demo.id]);
              return (
                <button
                  key={demo.id}
                  type="button"
                  className="sc-card"
                  onClick={() => toggleDemo(demo.id)}
                  aria-pressed={isExpanded}
                  aria-label={`${demo.context} shortcut: ${demo.trigger} expands to ${demo.expanded}`}
                >
                  <div className="sc-card-top">
                    <span className="sc-context">{demo.context}</span>
                    <span className="mono sc-trigger-pill">{demo.trigger} + Space</span>
                  </div>

                  <div className="sc-bubble-pair">
                    <div className="sc-bubble sc-bubble-before">
                      <span className="mono sc-trigger-text">{demo.trigger}</span>
                      <span className="sc-caret" aria-hidden="true" />
                    </div>

                    <svg
                      className="sc-arrow"
                      width="28"
                      height="24"
                      viewBox="0 0 28 24"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M5 4 C14 4, 14 14, 21 17"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      />
                      <path
                        d="M17 20 L22 17.5 L20 12"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>

                    <div className={`sc-bubble sc-bubble-after ${isExpanded ? "is-open" : ""}`}>
                      <span>{isExpanded ? demo.expanded : "Click to expand…"}</span>
                    </div>
                  </div>

                  <div className="sc-card-foot">
                    <span className="sc-action-chip">{demo.actionLabel}</span>
                    <span className="sc-hint">{isExpanded ? "Click to reset" : "Click to preview"}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
