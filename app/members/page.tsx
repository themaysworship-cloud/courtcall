"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { Avatar } from "@/components/Avatar";
import type { Profile } from "@/lib/types";
import { digitsOnly, formatPhone } from "@/lib/phone";
import { ClubName } from "@/components/SquadSwitcher";
import { supabase } from "@/lib/supabase";
import { inviteLink } from "@/lib/invite";

export default function MembersPage() {
  return (
    <Suspense>
      <Members />
    </Suspense>
  );
}

function Members() {
  const { members, squads, roles, isAdmin, auth } = useAuth();
  const params = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState("");
  const selected = params.get("u") ? members[params.get("u")!] : null;

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    return Object.values(members)
      .filter(
        (p) =>
          !needle ||
          p.full_name.toLowerCase().includes(needle) ||
          (digits.length > 0 && p.phone.replace(/\D/g, "").includes(digits)),
      )
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [members, q]);

  return (
    <main className="page">
      <header className="topbar">
        <div className="topbar-title">
          <h1>Members</h1>
          <ClubName />
          <span className="muted block">{Object.keys(members).length} members</span>
        </div>
        <InviteButton />
      </header>
      {isAdmin && <PendingRequests />}
      <input className="search" placeholder="Search by name or number" value={q} onChange={(e) => setQ(e.target.value)} />

      <ul className="member-list card">
        {list.map((p) => (
          <li key={p.id}>
            <button className="member-row" onClick={() => router.push(`/members?u=${p.id}`)}>
              <Avatar profile={p} size={44} />
              <div className="member-info">
                <strong>
                  {p.full_name || "New member"} {roles[p.id] === "admin" && <span className="tag admin">Admin</span>}
                </strong>
                <span className="muted small">
                  {p.phone ? formatPhone(p.phone) : "No phone yet"}
                  {p.skill_level ? ` · ${p.skill_level}` : ""}
                </span>
                <SquadChips userId={p.id} />
              </div>
            </button>
            {p.phone && <ContactButtons profile={p} compact />}
          </li>
        ))}
      </ul>

      {selected && (
        <div className="sheet-backdrop" onClick={() => router.push("/members")}>
          <div className="sheet profile-sheet" onClick={(e) => e.stopPropagation()}>
            <Avatar profile={selected} size={112} />
            <h2>{selected.full_name || "New member"}</h2>
            {selected.skill_level && <span className="pill">{selected.skill_level}</span>}
            <SquadChips userId={selected.id} />
            {selected.bio && <p>{selected.bio}</p>}
            {selected.phone ? (
              <>
                <p className="phone-big">{formatPhone(selected.phone)}</p>
                <ContactButtons profile={selected} />
              </>
            ) : (
              <p className="muted">No phone number added yet.</p>
            )}
            {isAdmin && squads.length > 0 && <AdminControls userId={selected.id} isMe={selected.id === auth?.user.id} />}
            <button className="btn ghost" onClick={() => router.push("/members")}>
              Close
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

function ContactButtons({ profile, compact }: { profile: Profile; compact?: boolean }) {
  const tel = digitsOnly(profile.phone);
  return (
    <div className={compact ? "contact compact" : "contact"}>
      <a className="btn ghost" href={`sms:${tel}`} aria-label={`Text ${profile.full_name}`}>
        💬{compact ? "" : " Text"}
      </a>
      <a className="btn ghost" href={`tel:${tel}`} aria-label={`Call ${profile.full_name}`}>
        📞{compact ? "" : " Call"}
      </a>
    </div>
  );
}

function InviteButton() {
  const { group } = useAuth();
  const [copied, setCopied] = useState(false);
  if (!group) return null;
  async function invite() {
    if (!group) return;
    const url = inviteLink(group.invite_code);
    const text =
      `Join ${group.name}! Sign up for the 5–7am courts at Springs East and chat with your squad. ` +
      `Your invite code is ${group.invite_code}. Open this link on your phone and it'll walk you through adding it to your home screen:`;
    if (navigator.share) {
      try {
        await navigator.share({ title: group.name, text, url });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
    } catch {
      window.prompt("Copy this invite:", `${text} ${url}`);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }
  return (
    <button className="btn primary invite" onClick={invite}>
      {copied ? "✓ Copied" : "+ Invite"}
    </button>
  );
}

/** The squads someone is in (and any request still waiting). */
function SquadChips({ userId }: { userId: string }) {
  const { squads, squadMembers } = useAuth();
  const mine = squadMembers.filter((m) => m.user_id === userId);
  if (!mine.length) return null;
  return (
    <span className="squad-chips">
      {squads
        .filter((s) => mine.some((m) => m.squad_id === s.id))
        .map((s) => {
          const pending = mine.find((m) => m.squad_id === s.id)?.status === "pending";
          return (
            <span key={s.id} className={`tag ${pending ? "pending" : "admin"}`}>
              {s.name}
              {pending ? " · asked" : ""}
            </span>
          );
        })}
    </span>
  );
}

/** Admins: squad requests waiting for approval. */
function PendingRequests() {
  const { squads, squadMembers, members, refreshSquads } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = squadMembers.filter((m) => m.status === "pending");
  if (!pending.length) return null;
  async function decide(userId: string, squadId: string, yes: boolean) {
    setBusy(userId + squadId);
    setError(null);
    const { error } = await supabase.rpc("set_squad", { target: userId, s: squadId, member: yes });
    if (error) setError(error.message);
    await refreshSquads();
    setBusy(null);
  }
  return (
    <section className="card">
      <h2>Squad requests</h2>
      {error && <p className="error">{error}</p>}
      <ul className="member-list">
        {pending.map((m) => {
          const p = members[m.user_id];
          const squad = squads.find((s) => s.id === m.squad_id);
          return (
            <li key={m.user_id + m.squad_id}>
              <div className="member-row">
                <Avatar profile={p} size={40} />
                <div className="member-info">
                  <strong>{p?.full_name || "New member"}</strong>
                  <span className="muted small">
                    Wants {squad?.name}
                    {p?.skill_level ? ` · skill ${p.skill_level}` : " · no skill level yet"}
                  </span>
                </div>
              </div>
              <div className="member-admin">
                <button className="chip on" disabled={busy !== null} onClick={() => decide(m.user_id, m.squad_id, true)}>
                  Approve
                </button>
                <button className="chip" disabled={busy !== null} onClick={() => decide(m.user_id, m.squad_id, false)}>
                  Decline
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Admins: change someone's squads and make them an admin. */
function AdminControls({ userId, isMe }: { userId: string; isMe: boolean }) {
  const { group, squads, squadMembers, roles, refreshSquads, refreshMembers } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isAdminUser = roles[userId] === "admin";
  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    setError(null);
    const { error } = await fn();
    if (error) setError(error.message);
    await Promise.all([refreshSquads(), refreshMembers()]);
    setBusy(false);
  }
  return (
    <div className="admin-controls">
      <div className="muted small">Squads</div>
      <div className="member-admin">
        {squads.map((s) => {
          const on = squadMembers.some((m) => m.user_id === userId && m.squad_id === s.id && m.status === "approved");
          return (
            <button
              key={s.id}
              className={`chip ${on ? "on" : ""}`}
              aria-pressed={on}
              disabled={busy}
              onClick={() => run(() => supabase.rpc("set_squad", { target: userId, s: s.id, member: !on }))}
            >
              {on ? "✓ " : ""}
              {s.name}
            </button>
          );
        })}
      </div>
      {!isMe && group && (
        <button
          className="btn ghost"
          disabled={busy}
          onClick={() => {
            if (!isAdminUser || confirm("Remove admin for this person?"))
              run(() =>
                supabase.rpc("set_role", { g: group.id, target: userId, new_role: isAdminUser ? "member" : "admin" }),
              );
          }}
        >
          {isAdminUser ? "Remove admin" : "Make admin"}
        </button>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
