"use client";

import { useState } from "react";

export default function SignInForm({ onSignedIn }: { onSignedIn: (email: string) => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function requestCode(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch("/api/auth/request-code", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
      const body = await response.json() as { error?: { message?: string } };
      if (!response.ok) throw new Error(body?.error?.message ?? "We couldn't send a code right now.");
      setSent(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "We couldn't send a code right now."); }
    finally { setBusy(false); }
  }

  async function verifyCode(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch("/api/auth/verify-code", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, code }) });
      const body = await response.json() as { error?: { message?: string } };
      if (!response.ok) throw new Error(body?.error?.message ?? "That code couldn't be verified.");
      onSignedIn(email.trim().toLowerCase());
    } catch (reason) { setError(reason instanceof Error ? reason.message : "That code couldn't be verified."); }
    finally { setBusy(false); }
  }

  return <div className="signin-block">
    <div className="signin-heading"><span className="signin-mark">b</span><div><h2>Sign in to continue</h2><p>Your tickets and booking details stay together here.</p></div></div>
    {!sent ? <form onSubmit={requestCode} className="signin-form">
      <label htmlFor="signin-email">Email address</label>
      <input id="signin-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
      <button className="primary-button" disabled={busy}>{busy ? "Sending code…" : "Email me a sign-in code"}</button>
    </form> : <form onSubmit={verifyCode} className="signin-form">
      <p className="code-sent-copy">We sent a 6-digit code to <strong>{email}</strong>.</p>
      <label htmlFor="signin-code">Sign-in code</label>
      <input id="signin-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" />
      <button className="primary-button" disabled={busy || code.length !== 6}>{busy ? "Checking…" : "Continue"}</button>
      <button className="text-button" type="button" onClick={() => { setSent(false); setCode(""); setError(""); }}>Use a different email</button>
    </form>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
