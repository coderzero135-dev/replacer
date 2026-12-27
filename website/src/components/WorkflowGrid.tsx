import { ClientOs, getOsCopy } from "../data/platform";
import {
  APP_MARQUEE,
  DOWNLOAD_BASE,
  INSTALLER_FILENAMES,
  TRUST_BULLETS,
} from "../data/siteData";
import { SpotlightCard } from "./SpotlightCard";

export function WorkflowGrid({ os = "windows" }: { os?: ClientOs } = {}) {
  const osCopy = getOsCopy(os);
  const repeatedApps = [...APP_MARQUEE, ...APP_MARQUEE];

  return (
    <>
      <div className="marquee-band" aria-label="Applications where Replacer works">
        <div className="marquee-track">
          {repeatedApps.map((name, idx) => (
            <span
              key={`${name}-${idx}`}
              className="marquee-app"
              tabIndex={idx < APP_MARQUEE.length ? 0 : -1}
              aria-hidden={idx >= APP_MARQUEE.length ? true : undefined}
            >
              {name}
            </span>
          ))}
        </div>
      </div>

      <section id="trust" className="section">
        <span id="architecture" />
        <div className="container">
          <div className="section-head">
            <div>
              <div className="eyebrow">Privacy and architecture</div>
              <h2 className="section-title">
                What Replacer does with your keystrokes
              </h2>
            </div>
            <p className="section-sub">
              A keyboard-level utility should earn trust before you install it.
              Here is what happens on disk and how you can test it yourself.
            </p>
          </div>

          <div className="trust-grid">
            <ul className="trust-list">
              {TRUST_BULLETS.map((item) => (
                <li key={item.title}>
                  <strong>{item.title}</strong>
                  <span>{item.detail}</span>
                </li>
              ))}
            </ul>

            <SpotlightCard as="aside" className="trust-verify-card">
              <span className="badge-tag">Verify it yourself</span>
              <h3 className="display" style={{ margin: 0, fontSize: 21 }}>
                How to test that the desktop app is offline
              </h3>
              <p style={{ margin: 0, fontSize: 15, color: "var(--muted)" }}>
                {osCopy.isMac ? (
                  <>
                    Block <code className="mono">Replacer</code> outbound traffic in
                    Little Snitch / pf on macOS (or Windows Defender Firewall on
                    Windows). Every typing fix, snippet, suggestion pill, and
                    offline key activation continues working identically.
                  </>
                ) : (
                  <>
                    Block <code className="mono">replacer.exe</code> outbound traffic
                    in Windows Defender Firewall (or Little Snitch / pf on macOS).
                    Every typing fix, snippet, suggestion pill, and offline key
                    activation continues working identically.
                  </>
                )}
              </p>

              <div className="code-block">
                {osCopy.isMac ? (
                  <>
                    <div># Verify the downloaded macOS DMG SHA-256 (Terminal):</div>
                    <div>
                      shasum -a 256 ~/Downloads/{INSTALLER_FILENAMES.macosDmg}
                    </div>
                  </>
                ) : (
                  <>
                    <div># Block outbound in Windows Firewall (admin PowerShell):</div>
                    <div>
                      New-NetFirewallRule -DisplayName &quot;Test Replacer Offline&quot;
                      -Direction Outbound -Program
                      &quot;$env:LOCALAPPDATA\Replacer\replacer.exe&quot; -Action Block
                    </div>
                  </>
                )}
              </div>

              <p style={{ margin: 0, fontSize: 13.5, color: "var(--muted)" }}>
                <strong>Latency note:</strong> Keystroke latency is measured in
                our Rust CI suite (<code className="mono">engine_bench</code> /{" "}
                <code className="mono">key_handling_p99_under_one_millisecond</code>
                ) over bounded hook-to-worker channels, keeping p99 decision time
                under 10 ms.
              </p>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                <a
                  className="btn-secondary btn-sm"
                  href={`${DOWNLOAD_BASE}/${INSTALLER_FILENAMES.windowsSums}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Windows SHA-256 sums
                </a>
                <a
                  className="btn-secondary btn-sm"
                  href={`${DOWNLOAD_BASE}/${INSTALLER_FILENAMES.macosSums}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  macOS SHA-256 sums
                </a>
              </div>
            </SpotlightCard>
          </div>
        </div>
      </section>
    </>
  );
}
