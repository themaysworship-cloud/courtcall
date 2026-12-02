"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { newPasswordProblem } from "@/lib/auth";

/** Opened from the "reset your password" email. The link signs you in for this step only. */
export default function ResetPasswordPage() {
  const [hasSession, setHasSession] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    // The email link puts the sign-in in the address; Supabase reads it on load.
    const hashError = new URLSearchParams(window.location.hash.slice(1)).get("error_description");
    if (hashError) setError(hashError.replace(/\+/g, " "));
    supabase.auth.getSession().then(({ data }) => setHasSession(Boolean(data.session)));
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "PASSWORD_RECOVERY" || s) setHasSession(true);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const problem = newPasswordProblem(password, confirm);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) setError(error.message);
    else setDone(true);
  }

  return (
    <main className="page center login">
      <div className="brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon.svg" alt="" width={72} height={72} />
        <h1>New password</h1>
      </div>
      <div className="card form">
        {done ? (
          <>
            <p className="notice">Your password is changed. Use it next time you sign in.</p>
            <p className="muted small">
              If you use the app from your home screen, open it from there and sign in with the new password.
            </p>
            <Link className="btn primary" href="/week">
              Open the app
            </Link>
          </>
        ) : hasSession === false ? (
          <>
            <p className="error">{error ?? "This reset link has expired or was already used."}</p>
            <Link className="btn primary" href="/login">
              Get a new link
            </Link>
          </>
        ) : (
          <form className="form" onSubmit={save}>
            <label>
              New password
              <input
                required
                type="password"
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
              />
            </label>
            <label>
              Type it again
              <input
                required
                type="password"
                minLength={6}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
              />
            </label>
            {error && <p className="error">{error}</p>}
            <button className="btn primary" disabled={busy || hasSession === null}>
              {busy ? "One sec…" : "Save new password"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
