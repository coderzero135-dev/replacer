import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { FAQ_DATA } from "../data/siteData";

export function FaqSection() {
  const [category, setCategory] = useState<"general" | "technical">("general");
  const [openId, setOpenId] = useState<string>("01");

  const items = FAQ_DATA[category];

  return (
    <section id="faq" className="section">
      <div className="container">
        <div className="faq-grid">
          <div>
            <div className="eyebrow">06 — ANSWERS</div>
            <h2 className="section-title" style={{ fontSize: "clamp(32px, 4vw, 48px)" }}>
              FAQ
            </h2>
            <div className="faq-tabs" role="radiogroup" aria-label="FAQ category">
              <button
                type="button"
                className="faq-tab-btn"
                aria-pressed={category === "general"}
                onClick={() => {
                  setCategory("general");
                  setOpenId("01");
                }}
              >
                General
              </button>
              <button
                type="button"
                className="faq-tab-btn"
                aria-pressed={category === "technical"}
                onClick={() => {
                  setCategory("technical");
                  setOpenId("01");
                }}
              >
                Technical
              </button>
            </div>
            <div className="faq-chevrons" aria-hidden="true">
              &gt;&gt;&gt;
            </div>
          </div>

          <div className="faq-list">
            {items.map((item) => {
              const isOpen = openId === item.id;
              return (
                <div key={item.id} className={`faq-item ${isOpen ? "open" : ""}`}>
                  <button
                    type="button"
                    className="faq-trigger"
                    aria-expanded={isOpen}
                    onClick={() => setOpenId(isOpen ? "" : item.id)}
                  >
                    <span className="faq-num">{item.id}</span>
                    <span>{item.q}</span>
                    <span className="faq-sign">{isOpen ? "-" : "+"}</span>
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
                        className="faq-answer"
                      >
                        {item.a}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
