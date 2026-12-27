import { useEffect, useState } from "react";

const CONSENT_KEY = "replacer-site-consent-v1";
const AGE_KEY = "replacer-age-confirmed-v1";

function readConsent() {
  try {
    return window.localStorage.getItem(CONSENT_KEY);
  } catch {
    return null;
  }
}

export function getAnalyticsConsent() {
  return readConsent() === "all";
}

export function SiteConsent() {
  const [ageConfirmed, setAgeConfirmed] = useState(() => {
    try { return window.localStorage.getItem(AGE_KEY) === "yes"; } catch { return false; }
  });
  const [consent, setConsent] = useState<string | null>(() => readConsent());
  useEffect(() => {
    const reset = () => {
      try { window.localStorage.removeItem(CONSENT_KEY); } catch { /* Keep the in-page preference prompt available. */ }
      setConsent(null);
      window.dispatchEvent(new Event("site-consent-change"));
    };
    window.addEventListener("site-consent-reset", reset);
    return () => window.removeEventListener("site-consent-reset", reset);
  }, []);

  function saveConsent(value: "essential" | "all") {
    try { window.localStorage.setItem(CONSENT_KEY, value); } catch { /* Keep this choice for the current page view. */ }
    setConsent(value);
    window.dispatchEvent(new Event("site-consent-change"));
  }

  function confirmAge() {
    try { window.localStorage.setItem(AGE_KEY, "yes"); } catch { /* Confirmation applies for this page view. */ }
    setAgeConfirmed(true);
  }

  return <>
    {!ageConfirmed && <div className="consent-backdrop" role="presentation"><section className="consent-card" role="dialog" aria-modal="true" aria-labelledby="age-check-title"><div className="eyebrow">Before you continue</div><h2 id="age-check-title">Age confirmation</h2><p>Please confirm that you meet the minimum age required to use this service where you live. This is a self-confirmation and does not verify your identity or age.</p><button type="button" className="btn-primary" onClick={confirmAge}>I meet the minimum age</button><p className="consent-small">If you do not meet the minimum age, please leave this site.</p></section></div>}
    {ageConfirmed && consent === null && <div className="consent-backdrop" role="presentation"><section className="consent-card" role="dialog" aria-modal="true" aria-labelledby="cookie-choice-title"><div className="eyebrow">Required choice</div><h2 id="cookie-choice-title">Cookie and analytics choices</h2><p>Choose whether to allow optional Vercel Speed Insights performance analytics. Essential sign-in cookies and local display preferences are used to provide the site. You must choose an option to continue.</p><p>Read our <a href="/privacy">Privacy Policy</a> and <a href="/terms">Terms</a>.</p><div className="consent-actions"><button type="button" className="btn-secondary btn-sm" onClick={() => saveConsent("essential")}>Essential only</button><button type="button" className="btn-primary btn-sm" onClick={() => saveConsent("all")}>Accept all</button></div></section></div>}
  </>;
}
