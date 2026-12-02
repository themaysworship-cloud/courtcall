"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { squadsForSkill } from "@/lib/squads";
import type { Squad } from "@/lib/types";
import { useAuth } from "./AuthProvider";
import { Avatar } from "./Avatar";

/**
 * Shown to someone who used an invite but hasn't been let in yet. The database shows them nothing else:
 * no chat, members, phone numbers or sign-ups. They can pick their squad here so the admin approves both at once.
 */
export function WaitingScreen() {
  const { auth, me, waitingGroups, refreshGroups } = useAuth();
  const club = waitingGroups[0];
  const myId = auth?.user.id;
  const [squads, setSquads] = useState<Squad[]>([]);
  const [asked, setAsked] = useState<string[] | null>(null);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!club || !myId) return;
    const [{ data: sq }, { data: mine }] = await Promise.all([
      supabase.from("squads").select("*").eq("group_id", club.id).order("sort"),
      supabase.from("squad_members").select("squad_id").eq("user_id", myId),
    ]);
    const list = (sq ?? []) as Squad[];
    setSquads(list);
    setAsked((mine ?? []).map((r) => r.squad_id as string).filter((id) => list.some((s) => s.id === id)));
  }, [club, myId]);

  useEffect(() => {
    load();
  }, [load]);

  if (!club) return null;
  const suggested = squadsForSkill(me?.skill_level, squads).map((s) => s.id);
  const chosen = picked ?? suggested;
  const askedNames = squads.filter((s) => asked?.includes(s.id)).map((s) => s.name);

  async function ask() {
    setBusy(true);
    setError(null);
    for (const id of chosen) {
      const { error } = await supabase.rpc("request_squad", { s: id });
      if (error) {
        setError(error.message);
        break;
      }
    }
    await load();
    setBusy(false);
  }

  async function check() {
    setChecking(true);
    await refreshGroups();
    setTimeout(() => setChecking(false), 600);
  }

  return (
    <main className="page center waiting">
      <div className="waiting-hero">
        <div className="waiting-avatar">
          <Avatar profile={me} size={84} />
          <span className="waiting-clock" aria-hidden>
            ⏳
          </span>
        </div>
        <h1>Waiting for approval</h1>
        <p className="muted">
          You&apos;re on the list for <strong className="text">{club.name}</strong>. An admin will let you in soon, and
          you&apos;ll get a notification when they do.
        </p>
      </div>

      {squads.length > 0 && asked !== null && (
        <section className="card waiting-card">
          {asked.length > 0 ? (
            <>
              <div className="waiting-step done">
                <span className="step-dot">✓</span>
                <div>
                  <strong>Squad picked</strong>
                  <div className="muted small">{askedNames.join(" and ")}</div>
                </div>
              </div>
              <div className="waiting-step">
                <span className="step-dot now" />
                <div>
                  <strong>An admin approves you</strong>
                  <div className="muted small">Then you can sign up for courts, chat and see the club.</div>
                </div>
              </div>
            </>
          ) : (
            <>
              <h2>Pick your squad</h2>
              <p className="muted small">
                {me?.skill_level
                  ? `Suggested from your ${me.skill_level} skill level. A 3.5 can be in both.`
                  : "A 3.5 can be in both. You can add your skill level after you're in."}
              </p>
              <div className="squad-options">
                {squads.map((s) => {
                  const on = chosen.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      className={`chip ${on ? "on" : ""}`}
                      aria-pressed={on}
                      onClick={() => setPicked(on ? chosen.filter((x) => x !== s.id) : [...chosen, s.id])}
                    >
                      {on ? "✓ " : ""}
                      {s.name}
                    </button>
                  );
                })}
              </div>
              {error && <p className="error">{error}</p>}
              <button className="btn primary full" disabled={busy || chosen.length === 0} onClick={ask}>
                {busy ? "Saving…" : "Save my squad"}
              </button>
            </>
          )}
        </section>
      )}

      <button className="btn ghost" disabled={checking} onClick={check}>
        {checking ? "Checking…" : "Check again"}
      </button>
      <button className="link-btn" onClick={() => supabase.auth.signOut()}>
        Sign out
      </button>
    </main>
  );
}
