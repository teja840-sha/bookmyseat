"use client";

import { Ticket } from "lucide-react";
import { useEffect, useState } from "react";

const signInMessages: Record<string, string> = {
  google_unavailable: "Sign-in is temporarily unavailable. Please try again later.",
  invalid_request: "That sign-in attempt expired. Please try again.",
  cancelled: "Google sign-in was cancelled.",
  account_unavailable: "We couldn’t open this account. Please contact support.",
  account_conflict: "This Google account is already linked to another booking account. Please contact support.",
  google_failed: "Google sign-in couldn’t be completed. Please try again.",
};

export default function SignInForm({ returnTo = "/account" }: { returnTo?: string }) {
  const [googleReady, setGoogleReady] = useState(false);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/google/status", { cache: "no-store", signal: AbortSignal.timeout(5000) })
      .then(async (response) => {
        const body = await response.json() as { enabled?: boolean };
        if (!cancelled) setGoogleReady(response.ok && body.enabled === true);
      })
      .catch(() => { if (!cancelled) setGoogleReady(false); })
      .finally(() => { if (!cancelled) setChecking(false); });
    const code = new URLSearchParams(window.location.search).get("signin");
    if (code && signInMessages[code]) setError(signInMessages[code]);
    return () => { cancelled = true; };
  }, []);

  function continueWithGoogle() {
    if (!googleReady || busy) return;
    setBusy(true);
    const target = `/api/auth/google/start?return_to=${encodeURIComponent(returnTo)}`;
    window.location.assign(target);
  }

  return <div className="signin-block">
    <div className="signin-heading">
      <span className="signin-mark"><Ticket size={21} strokeWidth={2.1} /></span>
      <div><h2>Sign in</h2><p>Use Google to access your bookings and tickets.</p></div>
    </div>
    <button className="google-signin-button" type="button" aria-busy={checking || busy} aria-describedby={!checking && !googleReady ? "google-signin-status" : undefined} disabled={!googleReady || checking || busy} onClick={continueWithGoogle}>
      <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.72 7.18l7.62 5.91c4.45-4.11 7.14-10.17 7.14-17.56Z"/><path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.75-4.59l-7.98-6.2A23.94 23.94 0 0 0 0 24c0 3.9.94 7.59 2.56 10.78l7.97-6.19Z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.89l-7.62-5.91c-2.12 1.43-4.84 2.28-8.28 2.28-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.2C6.51 42.62 14.62 48 24 48Z"/></svg>
      <span>{checking ? "Checking sign-in…" : busy ? "Opening Google…" : "Continue with Google"}</span>
    </button>
    {!checking && !googleReady && <p className="signin-setup-note" id="google-signin-status" role="status">Sign-in is temporarily unavailable. Please try again later.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="signin-assurance"><span className="signin-assurance-mark">✓</span><p>Your bookings and tickets stay together in one account.</p></div>
  </div>;
}
