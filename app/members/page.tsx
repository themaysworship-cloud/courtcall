"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PROFILE_COLS, useAuth } from "@/components/AuthProvider";
import { Avatar } from "@/components/Avatar";
import type { Profile } from "@/lib/types";
import { digitsOnly, formatPhone } from "@/lib/phone";
import { ClubName } from "@/components/SquadSwitcher";
import { supabase } from "@/lib/supabase";
import { inviteLink } from "@/lib/invite";
import { membersForTab, memberTabs } from "@/lib/memberTabs";
import { announceApproved } from "@/lib/push";
import { openDm } from "@/lib/openDm";

export default function MembersPage() {
  return (
    <Suspense>
      <Members />
    </Suspense>
  );
}

function Members() {
  const { members, squads, squadMembers, roles, isAdmin, auth, phones } = useAuth();
  const params = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState("all");
  const selected = params.get("u") ? members[params.get("u")!] : null;
  const tabs = memberTabs(squads);
  const myId = auth?.user.id;

  const everyone = useMemo(
    () => Object.values(members).sort((a, b) => (a.full_name || "").localeCompare(b.full_name || "")),
    [members],
  );
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    const onTab = new Set(membersForTab(everyone.map((p) => p.id), squadMembers, tab));
    return everyone.filter(
      (p) =>
        onTab.has(p.id) &&
        (!needle ||
          (p.full_name || "").toLowerCase().includes(needle) ||
          // Only admins have numbers to search by.
          (digits.length > 0 && (phones[p.id] ?? "").replace(/\D/g, "").includes(digits))),
    );
  }, [everyone, squadMembers, tab, q, phones]);
  const tabCount = (id: string) => membersForTab(everyone.map((p) => p.id), squadMembers, id).length;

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
      {isAdmin && <WaitingForApproval />}
      {isAdmin && <PendingRequests />}
      {isAdmin && <InviteCodeCard />}
      {tabs.length > 1 && (
        <div className="segmented member-tabs" role="tablist" aria-label="Squads">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
              {t.label}
              <span className="tab-count">{tabCount(t.id)}</span>
            </button>
          ))}
        </div>
      )}
      <input
        className="search"
        placeholder={isAdmin ? "Search by name or number" : "Search by name"}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />

      <ul className="member-list card">
        {list.length === 0 && <li className="muted small empty-row">Nobody here yet.</li>}
        {list.map((p) => (
          <li key={p.id}>
            <button className="member-row" onClick={() => router.push(`/members?u=${p.id}`)}>
              <Avatar profile={p} size={44} />
              <div className="member-info">
                <strong>
                  {p.full_name || "New member"} {roles[p.id] === "admin" && <span className="tag admin">Admin</span>}
                </strong>
                <span className="muted small">
                  {isAdmin ? (phones[p.id] ? formatPhone(phones[p.id]) : "No phone yet") : p.skill_level ? `Skill ${p.skill_level}` : ""}
                  {isAdmin && p.skill_level ? ` · ${p.skill_level}` : ""}
                </span>
                <SquadChips userId={p.id} />
              </div>
            </button>
            {p.id !== myId &&
              (isAdmin && phones[p.id] ? (
                <ContactButtons profile={p} phone={phones[p.id]} compact />
              ) : (
                <MessageButton userId={p.id} name={p.full_name} compact />
              ))}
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
            {selected.id === myId ? (
              phones[selected.id] && <p className="phone-big">{formatPhone(phones[selected.id])}</p>
            ) : isAdmin ? (
              <>
                {phones[selected.id] ? (
                  <>
                    <p className="phone-big">{formatPhone(phones[selected.id])}</p>
                    <ContactButtons profile={selected} phone={phones[selected.id]} />
                  </>
                ) : (
                  <p className="muted">No phone number added yet.</p>
                )}
                <MessageButton userId={selected.id} name={selected.full_name} />
              </>
            ) : (
              <MessageButton userId={selected.id} name={selected.full_name} primary />
            )}
            {isAdmin && (
              <AdminControls
                userId={selected.id}
                name={selected.full_name || "this member"}
                isMe={selected.id === auth?.user.id}
                onRemoved={() => router.push("/members")}
              />
            )}
            <button className="btn ghost" onClick={() => router.push("/members")}>
              Close
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

/** Start (or open) a private conversation. */
function MessageButton({ userId, name, compact, primary }: { userId: string; name: string; compact?: boolean; primary?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setError(null);
    const r = await openDm(userId);
    if ("error" in r) {
      setError(r.error);
      setBusy(false);
    } else router.push(`/chat/dm?t=${r.threadId}`);
  }
  return (
    <>
      <button
        className={compact ? "btn ghost msg-btn compact" : `btn ${primary ? "primary" : "ghost"} msg-btn full`}
        disabled={busy}
        onClick={go}
        aria-label={`Message ${name || "this member"}`}
      >
        {compact ? <MessageGlyph /> : busy ? "Opening…" : "Message"}
      </button>
      {error && !compact && <p className="error">{error}</p>}
    </>
  );
}

function MessageGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
    </svg>
  );
}

function ContactButtons({ profile, phone, compact }: { profile: Profile; phone: string; compact?: boolean }) {
  const tel = digitsOnly(phone);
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

type Waiter = { user_id: string; joined_at: string; profile: Profile | null; squads: string[] };

/** Admins: people who used the invite and are waiting to get in. One tap lets them into the club and their squad. */
function WaitingForApproval() {
  const { group, squads, refreshSquads, refreshMembers } = useAuth();
  const [list, setList] = useState<Waiter[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const gid = group?.id;

  const load = useCallback(async () => {
    if (!gid) return;
    const { data: rows, error } = await supabase
      .from("group_members")
      .select("user_id, joined_at")
      .eq("group_id", gid)
      .eq("status", "pending")
      .order("joined_at");
    if (error || !rows) return setList([]); // before migration 007: nobody waits
    const ids = rows.map((r) => r.user_id as string);
    if (!ids.length) return setList([]);
    const [{ data: people }, { data: picks }] = await Promise.all([
      supabase.from("profiles").select(PROFILE_COLS).in("id", ids),
      supabase.from("squad_members").select("user_id, squad_id").in("user_id", ids),
    ]);
    setList(
      rows.map((r) => ({
        user_id: r.user_id as string,
        joined_at: r.joined_at as string,
        profile: ((people ?? []) as unknown as Profile[]).find((p) => p.id === r.user_id) ?? null,
        squads: (picks ?? []).filter((x) => x.user_id === r.user_id).map((x) => x.squad_id as string),
      })),
    );
  }, [gid]);

  useEffect(() => {
    load();
    if (!gid) return;
    const ch = supabase
      .channel(`waiting-${gid}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "group_members" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "squad_members" }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [gid, load]);

  if (!list.length || !gid) return null;

  async function decide(w: Waiter, yes: boolean) {
    const name = w.profile?.full_name || "this person";
    if (!yes && !confirm(`Turn down ${name}? They'd need the invite link and a new approval to try again.`)) return;
    setBusy(w.user_id);
    setError(null);
    const { error } = await supabase.rpc(yes ? "approve_member" : "decline_member", { g: gid, target: w.user_id });
    if (error) setError(error.message);
    else if (yes) announceApproved(gid!, w.user_id);
    await Promise.all([load(), refreshMembers(), refreshSquads()]);
    setBusy(null);
  }

  return (
    <section className="card waiting-list">
      <h2>
        Waiting for approval <span className="count-badge">{list.length}</span>
      </h2>
      {error && <p className="error">{error}</p>}
      <ul className="member-list">
        {list.map((w) => {
          const names = squads.filter((s) => w.squads.includes(s.id)).map((s) => s.name);
          return (
            <li key={w.user_id} className="waiter">
              <div className="member-row">
                <Avatar profile={w.profile} size={44} />
                <div className="member-info">
                  <strong>{w.profile?.full_name || "New member"}</strong>
                  <span className="muted small">
                    {w.profile?.skill_level ? `Skill ${w.profile.skill_level}` : "No skill level yet"}
                    {" · "}
                    {names.length ? `wants ${names.join(" and ")}` : "hasn't picked a squad yet"}
                  </span>
                </div>
              </div>
              <div className="waiter-actions">
                <button className="btn primary" disabled={busy !== null} onClick={() => decide(w, true)}>
                  {busy === w.user_id ? "One sec…" : "Approve"}
                </button>
                <button className="btn ghost" disabled={busy !== null} onClick={() => decide(w, false)}>
                  Turn down
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="muted small">Approving lets them into the club and the squad they picked.</p>
    </section>
  );
}

/** Admins: squad requests waiting for approval. */
function PendingRequests() {
  const { squads, squadMembers, members, refreshSquads } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // New people's squad picks are approved along with them (Waiting for approval); this card is for members.
  const pending = squadMembers.filter((m) => m.status === "pending" && members[m.user_id]);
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
function AdminControls({
  userId,
  name,
  isMe,
  onRemoved,
}: {
  userId: string;
  name: string;
  isMe: boolean;
  onRemoved: () => void;
}) {
  const { group, squads, squadMembers, roles, refreshSquads, refreshMembers } = useAuth();
  const ownerIds = useOwnerIds();
  const isOwnerUser = ownerIds.includes(userId);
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
    return !error;
  }
  return (
    <div className="admin-controls">
      {squads.length > 0 && <div className="muted small">Squads</div>}
      <div className="member-admin">
        {squads.map((s) => {
          const on = squadMembers.some((m) => m.user_id === userId && m.squad_id === s.id && m.status === "approved");
          return (
            <button
              key={s.id}
              className={`chip ${on ? "on" : ""}`}
              aria-pressed={on}
              disabled={busy}
              onClick={() => {
                if (on && !confirm(`Take ${name} out of ${s.name}? Their upcoming sign-ups on that list come off.`)) return;
                run(() => supabase.rpc("set_squad", { target: userId, s: s.id, member: !on }));
              }}
            >
              {on ? "✓ " : ""}
              {s.name}
            </button>
          );
        })}
      </div>
      {!isMe && group && !(isOwnerUser && isAdminUser) && (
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
      {isOwnerUser && <p className="muted small">App owner: always an admin, and can&apos;t be removed.</p>}
      {!isMe && !isOwnerUser && group && (
        <button
          className="btn ghost danger"
          disabled={busy}
          onClick={async () => {
            if (
              !confirm(
                `Remove ${name} from ${group.name}? Their upcoming sign-ups come off the lists and their squads are cleared. They'd need a new squad approval to come back.`,
              )
            )
              return;
            if (await run(() => supabase.rpc("remove_member", { g: group.id, target: userId }))) onRemoved();
          }}
        >
          Remove from club
        </button>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** Who the app owner is (always an admin, can't be removed). Empty before the database update runs. */
function useOwnerIds(): string[] {
  const { group } = useAuth();
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    if (!group) return;
    let alive = true;
    supabase.rpc("club_owner_ids", { g: group.id }).then(({ data }) => {
      if (alive && Array.isArray(data)) setIds(data.map((r) => (typeof r === "string" ? r : String(Object.values(r)[0]))));
    });
    return () => {
      alive = false;
    };
  }, [group]);
  return ids;
}

/** Admins: the invite code, and a new one if the link got out. */
function InviteCodeCard() {
  const { group, refreshGroups } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  if (!group) return null;
  async function reset() {
    if (!group) return;
    if (!confirm("Make a new invite code? The old invite link and code stop working right away.")) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc("reset_invite_code", { g: group.id });
    if (error) setError(error.message);
    else setDone(true);
    await refreshGroups();
    setBusy(false);
  }
  return (
    <section className="card invite-card">
      <div>
        <div className="muted small">Invite code</div>
        <strong className="invite-code">{group.invite_code}</strong>
        {done && <div className="notice small">New code made. The old link no longer works.</div>}
        {error && <p className="error">{error}</p>}
      </div>
      <button className="btn ghost" disabled={busy} onClick={reset}>
        {busy ? "One sec…" : "New invite code"}
      </button>
    </section>
  );
}
