"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { squadsForSkill } from "@/lib/squads";
import { useAuth } from "./AuthProvider";

/** The club name. */
export function ClubName({ className = "" }: { className?: string }) {
  const { group } = useAuth();
  if (!group) return null;
  return <span className={`club-name ${className}`}>{group.name}</span>;
}

/** Squad toggle for the week screen: only squads I can see (3.0 – 3.5 shows as "guest" for 3.5 – 4.0 members). */
export function SquadSwitcher() {
  const { squadViews, squad, switchSquad } = useAuth();
  if (!squad || squadViews.length === 0) return null;
  if (squadViews.length === 1) return <div className="squad-static">{squad.name}</div>;
  return (
    <div className="squad-toggle" role="tablist" aria-label="Squad">
      {squadViews.map((v) => (
        <button
          key={v.squad.id}
          role="tab"
          aria-selected={v.squad.id === squad.id}
          className={v.squad.id === squad.id ? "on" : ""}
          onClick={() => switchSquad(v.squad.id)}
        >
          {v.squad.name}
          {v.access === "member" && <small className="tab-tag"> · mine</small>}
          {v.access === "guest" && <small className="tab-tag"> · guest</small>}
        </button>
      ))}
    </div>
  );
}

/**
 * For someone who isn't in a squad yet: pick one (suggested from their skill level), then wait for an admin.
 * Someone whose request is waiting sees that instead.
 */
export function SquadPicker() {
  const { auth, me, squads, squadMembers, refreshSquads } = useAuth();
  const myId = auth?.user.id;
  const pending = squadMembers.filter((m) => m.user_id === myId && m.status === "pending");
  const suggested = squadsForSkill(me?.skill_level, squads).map((s) => s.id);
  // Starts on the suggested squads until the person taps a chip.
  const [picked, setPicked] = useState<string[] | null>(null);
  const chosen = picked ?? suggested;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!squads.length) return null;
  if (pending.length) {
    const names = squads.filter((s) => pending.some((p) => p.squad_id === s.id)).map((s) => s.name);
    return (
      <article className="card squad-pick">
        <h2>Almost in</h2>
        <p className="muted">
          You asked to join {names.join(" and ")}. An admin will approve it, and then you can sign up for courts.
        </p>
      </article>
    );
  }

  async function send() {
    setBusy(true);
    setError(null);
    for (const id of chosen) {
      const { error } = await supabase.rpc("request_squad", { s: id });
      if (error) {
        setError(error.message);
        break;
      }
    }
    await refreshSquads();
    setBusy(false);
  }

  return (
    <article className="card squad-pick">
      <h2>Pick your squad</h2>
      <p className="muted small">
        {me?.skill_level
          ? `Suggested from your ${me.skill_level} skill level. A 3.5 can be in both.`
          : "Add your skill level on the Me tab and we'll suggest one. A 3.5 can be in both."}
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
      <button className="btn primary full" disabled={busy || chosen.length === 0} onClick={send}>
        {busy ? "Sending…" : "Ask to join"}
      </button>
      <p className="muted small">An admin approves new squad members.</p>
    </article>
  );
}
