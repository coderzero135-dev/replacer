export function OfflineSceneCard() {
  return (
    <section className="local-processing-card" aria-labelledby="local-processing-title">
      <div className="local-processing-copy">
        <div className="eyebrow">Local processing</div>
        <h3 id="local-processing-title">Your typing stays on your device</h3>
        <p>
          Replacer applies spelling corrections and expands shortcuts on your
          computer as you type.
        </p>
      </div>

      <div className="local-processing-sample" aria-label="Example of a local spelling correction">
        <div className="local-processing-status">
          <span className="local-status-dot" aria-hidden="true" />
          <span>Typing example</span>
          <span className="local-status-label">On this device</span>
        </div>
        <div className="local-sample-row">
          <span className="local-sample-label">Before</span>
          <span>I definately sent the notes</span>
        </div>
        <div className="local-sample-row">
          <span className="local-sample-label">After</span>
          <span>I <strong>definitely</strong> sent the notes</span>
        </div>
      </div>
    </section>
  );
}
