import { motion } from "motion/react";
import { useReplacerStore } from "../app/store";
import { PageId } from "../app/types";
import { PageIcon } from "./Icons";

export interface NavEntry {
  id: PageId;
  label: string;
  section: string;
}

export const NAV_SECTIONS: Array<{ title: string; items: Array<{ id: PageId; label: string }> }> = [
  {
    title: "General",
    items: [
      { id: "overview", label: "Overview" },
      { id: "typo_casing", label: "Typo and casing" },
      { id: "suggestions", label: "Word suggestions" },
      { id: "macros", label: "Text macros" },
    ],
  },
  {
    title: "Controls",
    items: [
      { id: "word_guard", label: "Word guard" },
      { id: "app_rules", label: "App rules" },
      { id: "caret_pill", label: "Caret pill" },
    ],
  },
  {
    title: "System",
    items: [
      { id: "diagnostics", label: "Diagnostics" },
      { id: "preferences", label: "Preferences" },
      { id: "backup", label: "Backup and import" },
    ],
  },
];

export const ALL_NAV_ITEMS: NavEntry[] = NAV_SECTIONS.flatMap((section) =>
  section.items.map((item) => ({
    ...item,
    section: section.title,
  }))
);

export function FloatingSidebar() {
  const activePage = useReplacerStore((s) => s.activePage);
  const setActivePage = useReplacerStore((s) => s.setActivePage);

  return (
    <aside className="sidebar" aria-label="Primary navigation">
      {NAV_SECTIONS.map((section) => (
        <div key={section.title} className="sidebar-group">
          <div className="sidebar-group-title">{section.title}</div>
          <div className="sidebar-list">
            {section.items.map((item) => {
              const active = item.id === activePage;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="nav-item"
                  aria-current={active ? "page" : undefined}
                  onClick={() => setActivePage(item.id)}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-pill"
                      className="nav-pill"
                      transition={{ type: "spring", stiffness: 400, damping: 32 }}
                    />
                  )}
                  <span className="tile">
                    <PageIcon page={item.id} />
                  </span>
                  <span className="nav-label">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <div className="sidebar-footer">
        <span>100% Offline</span>
        <span>by nips</span>
      </div>
    </aside>
  );
}
