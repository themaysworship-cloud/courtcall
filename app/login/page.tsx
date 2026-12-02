"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { resetRedirectUrl } from "@/lib/auth";

export default function LoginPage() {
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    if (mode === "signup" && password !== confirm) {
      setError("Passwords don't match. Please type them again.");
      setBusy(false);
      return;
    }
    if (mode === "forgot") {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: resetRedirectUrl(window.location.origin),
      });
      if (error) setError(error.message);
      else setNotice("If that email has an account, a reset link is on its way. Open it on this phone to pick a new password.");
    } else if (mode === "signin") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setError(error.message);
    } else {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName.trim(), phone: phone.trim() } },
      });
      if (error) setError(error.message);
      else if (!data.session) setNotice("Check your email to confirm your account, then sign in.");
    }
    setBusy(false);
  }

  return (
    <main className="page center login">
      <div className="brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon.svg" alt="" width={72} height={72} />
        <h1>RYVL RIVALS</h1>
        <p className="muted">Courts, squads and chat for the club</p>
      </div>

      <form className="card form" onSubmit={submit}>
        {mode === "forgot" ? (
          <p className="muted small">Type the email you sign in with and we&apos;ll send you a link to pick a new password.</p>
        ) : (
        <div className="segmented">
          <button type="button" className={mode === "signin" ? "on" : ""} onClick={() => setMode("signin")}>
            Sign in
          </button>
          <button
            type="button"
            className={mode === "signup" ? "on" : ""}
            onClick={() => {
              setMode("signup");
              setConfirm("");
            }}
          >
            Create account
          </button>
        </div>
        )}

        {mode === "signup" && (
          <>
            <label>
              Full name
              <input required value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" />
            </label>
            <label>
              Cell phone
              <input
                required
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
                placeholder="(555) 123-4567"
              />
              <small className="muted">Other members can see this so you can text outside the app.</small>
            </label>
          </>
        )}
        <label>
          Email
          <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </label>
        {mode !== "forgot" && (
        <label>
          Password
          <input
            required
            type="password"
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
          />
        </label>
        )}
        {mode === "signup" && (
          <label>
            Confirm password
            <input
              required
              type="password"
              minLength={6}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              aria-invalid={confirm.length > 0 && confirm !== password}
            />
            {confirm.length > 0 && (
              <small className={confirm === password ? "notice" : "error"}>
                {confirm === password ? "✓ Passwords match" : "Passwords don't match yet"}
              </small>
            )}
          </label>
        )}

        {error && <p className="error">{error}</p>}
        {notice && <p className="notice">{notice}</p>}

        <button className="btn primary" disabled={busy}>
          {busy ? "One sec…" : mode === "signin" ? "Sign in" : mode === "forgot" ? "Send reset link" : "Create account"}
        </button>
        {mode === "signin" && (
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setMode("forgot");
              setError(null);
              setNotice(null);
            }}
          >
            Forgot password?
          </button>
        )}
        {mode === "forgot" && (
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setMode("signin");
              setError(null);
              setNotice(null);
            }}
          >
            Back to sign in
          </button>
        )}
      </form>
    </main>
  );
}
