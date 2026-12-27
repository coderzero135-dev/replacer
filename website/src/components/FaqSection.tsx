import { FAQ_ITEMS } from "../data/siteData";

export function FaqSection() {
  return (
    <section id="faq" className="section">
      <div className="container">
        <div className="faq-split">
          <div>
            <h2 className="section-title">Questions</h2>
            <p className="section-sub" style={{ marginTop: 10 }}>
              Straight answers on offline privacy, trial limits, and licensing.
            </p>
          </div>

          <div className="faq-list">
            {FAQ_ITEMS.map((item, idx) => (
              <details key={item.id} className="faq-item" open={idx === 0}>
                <summary className="faq-summary">
                  <span className="faq-summary-left">
                    <span className="faq-num">{item.id}</span>
                    <span>{item.q}</span>
                  </span>
                  <span aria-hidden="true" className="faq-plus" />
                </summary>
                <div className="faq-answer">{item.a}</div>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
