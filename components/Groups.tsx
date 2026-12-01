"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "./AuthProvider";
import { peekPendingInvite } from "@/lib/invite";

function JoinForm({ onDone, onBack }: { onDone?: () => void; onBack?: () => void }) {
  const { joinGroup } = useAuth();
  const [code, setCode] = useState(() => peekPendingInvite() ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await joinGroup(code);
      onDone?.();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }
  return (
    <form className="form" onSubmit={submit}>
      <h2>Join the club</h2>
      <label>
        Invite code
        <input
          required
          className="code-input"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="ABC123"
          autoCapitalize="characters"
          autoComplete="off"
          maxLength={12}
        />
        <small className="muted">It&apos;s the 6 letters at the end of the invite link.</small>
      </label>
      {error && <p className="error">{error}</p>}
      <button className="btn primary" disabled={busy}>
        {busy ? "Joining…" : "Join"}
      </button>
      {onBack && (
        <button type="button" className="link-btn" onClick={onBack}>
          ‹ Back
        </button>
      )}
    </form>
  );
}

/** Shown to someone who is signed in but isn't in any group yet. */
export function JoinScreen() {
  return (
    <main className="page center login">
      <div className="brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon.svg" alt="" width={72} height={72} />
        <h1>RYVL RIVALS</h1>
        <p className="muted">Enter the invite code from your club&apos;s link to get started.</p>
      </div>
      <div className="card form-wrap">
        <JoinForm />
      </div>
      <button className="link-btn" onClick={() => supabase.auth.signOut()}>
        Sign out
      </button>
    </main>
  );
}
