import { COMPARISON_ROWS } from "../data/siteData";

export function ComparisonSection() {
  return (
    <section id="comparison" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">05 — WHY REPLACER WINS</div>
            <h2 className="section-title">LOCAL RUST VS. CLOUD EXTENSIONS</h2>
          </div>
          <p className="section-sub">
            Why pay monthly for slow browser add-ons when native Rust autocorrect + macros work
            system-wide offline?
          </p>
        </div>

        <div className="eng-box is-active latency-box">
          <span className="corner-tick tl" />
          <span className="corner-tick tr" />
          <span className="corner-tick bl" />
          <span className="corner-tick br" />

          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 13.5,
                fontWeight: 700,
              }}
            >
              <span>Replacer Native Rust Hook (Measured Criterion Mean)</span>
              <span className="mono" style={{ color: "var(--accent)" }}>
                2.52 µs (0.0025 ms)
              </span>
            </div>
            <div className="latency-bar-track">
              <div className="latency-bar-fill" style={{ width: "2.5%" }} />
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
              <span>Typical Cloud Browser Grammar Add-on</span>
              <span className="mono">~250 ms round-trip</span>
            </div>
            <div className="latency-bar-track">
              <div
                style={{
                  width: "92%",
                  height: "100%",
                  borderRadius: 999,
                  background: "rgba(255,255,255,0.22)",
                }}
              />
            </div>
          </div>
        </div>

        <div className="eng-box">
          <span className="corner-tick tl" />
          <span className="corner-tick tr" />
          <span className="corner-tick bl" />
          <span className="corner-tick br" />

          <div className="comp-table-wrap">
            <table className="comp-table">
            <thead>
              <tr>
                <th>Capability</th>
                <th className="col-replacer">Replacer Desktop</th>
                <th>Grammarly / Browser Add-ons</th>
                <th>Cloud SaaS Expanders</th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.capability}>
                  <td style={{ fontWeight: 600 }}>{row.capability}</td>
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
