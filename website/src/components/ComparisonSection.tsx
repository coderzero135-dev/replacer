import { COMPARISON_ROWS } from "../data/siteData";

export function ComparisonSection() {
  return (
    <section id="comparison" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">How it compares</div>
            <h2 className="section-title">Local desktop speed vs. browser add-ons</h2>
          </div>
          <p className="section-sub">
            Works in native desktop apps as well as browsers — without monthly fees or sending what
            you type to the cloud.
          </p>
        </div>

        <div className="surface-card latency-box">
          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 13.5,
                fontWeight: 600,
              }}
            >
              <span>Replacer (runs locally on your computer)</span>
              <span className="mono" style={{ color: "var(--accent)" }}>
                0.003 ms (instant)
              </span>
            </div>
            <div className="latency-bar-track">
              <div className="latency-bar-fill" style={{ width: "3%" }} />
            </div>
          </div>

          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 13.5,
                color: "var(--muted)",
              }}
            >
              <span>Cloud browser grammar extension</span>
              <span className="mono">~180–250 ms round-trip</span>
            </div>
            <div className="latency-bar-track">
              <div
                style={{
                  width: "88%",
                  height: "100%",
                  borderRadius: 999,
                  background: "rgba(255,255,255,0.2)",
                }}
              />
            </div>
          </div>
        </div>

        <div className="surface-card">
          <div className="comp-table-wrap">
            <table className="comp-table">
              <thead>
                <tr>
                  <th>Feature</th>
                  <th className="col-replacer">Replacer</th>
                  <th>Browser extensions</th>
                  <th>SaaS text expanders</th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.capability}>
                    <td style={{ fontWeight: 500 }}>{row.capability}</td>
                    <td className="col-replacer">{row.replacer}</td>
                    <td style={{ color: "var(--muted)" }}>{row.browserExt}</td>
                    <td style={{ color: "var(--muted)" }}>{row.cloudSaas}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
