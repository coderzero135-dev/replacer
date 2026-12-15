import { FAQ_ITEMS } from "../data/siteData";

export function FaqSection() {
  return (
    <section id="faq" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">Frequently asked questions</div>
            <h2 className="section-title">
              Straight answers on privacy, compatibility, and offline licensing
            </h2>
          </div>
        </div>

        <div className="faq-list">
          {FAQ_ITEMS.map((item, idx) => (
            <details key={item.id} className="faq-item" open={idx === 0}>
              <summary className="faq-summary">
                <span>{item.q}</span>
                <span aria-hidden="true" className="mono" style={{ color: "var(--muted)" }}>
                  +
                </span>
              </summary>
              <div className="faq-answer">{item.a}</div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
