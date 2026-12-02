"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import { Avatar } from "@/components/Avatar";
import { ClubName, SquadPicker, SquadSwitcher } from "@/components/SquadSwitcher";
import type { DayRsvp } from "@/lib/types";
import { COURT_SIZE, COURT_TIME_LABEL } from "@/lib/config";
import { buildLineup, canUndoCombine, dayLineup, dayLocked, type Lineup } from "@/lib/lineup";
import { canSignUp } from "@/lib/squads";
import { chatHref, dayRoom } from "@/lib/rooms";
import { cached, remember } from "@/lib/cache";
import { getPushState, knownPushState, reportCourtChange, type PushState } from "@/lib/push";
import { addDays, dayLabel, fromISODate, rangeLabel, startOfWeek, toISODate, weekDays } from "@/lib/dates";
import { courtNeed, nudgeCandidates, nudgeDateOpen } from "@/lib/nudge";
import { sendNudge } from "@/lib/push";

/** Opened from a nudge: /week?d=2026-12-10&s=<squad>. */
function linkedDay(): { date: string | null; squad: string | null } {
  if (typeof window === "undefined") return { date: null, squad: null };
  const p = new URLSearchParams(window.location.search);
  const d = p.get("d");
  return { date: d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null, squad: p.get("s") };
}

let savedScroll: number | null = null;

export default function WeekPage() {
  const { auth, members, group, squads, squadMembers, mySquadIds, squadViews, squad, isAdmin, switchSquad } = useAuth();
  const viewOnly = squadViews.find((v) => v.squad.id === squad?.id)?.access === "view";
  const myId = auth!.user.id;
  const gid = group?.id ?? "";
  const [link] = useState(linkedDay);
  const [sunday, setSunday] = useState(() => startOfWeek(link.date ? fromISODate(link.date) : new Date()));
  const [rsvps, setRsvps] = useState<DayRsvp[]>(
    () => cached<DayRsvp[]>(`week:${gid}:${toISODate(startOfWeek(new Date()))}`) ?? [],
  );
  const [combinedDays, setCombinedDays] = useState<string[]>(
    () => cached<string[]>(`combined:${gid}:${toISODate(startOfWeek(new Date()))}`) ?? [],
  );
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(() => cached(`week:${gid}:${toISODate(startOfWeek(new Date()))}`) !== undefined);
  const [busyDay, setBusyDay] = useState<string | null>(null);
  const scrolled = useRef(false);
  const todayRef = useRef<HTMLElement>(null);
  const [push, setPush] = useState<PushState | null>(() => knownPushState());

  useEffect(() => {
    getPushState().then(setPush);
  }, []);
  // A nudge opens that squad's list.
  useEffect(() => {
    if (link.squad && squadViews.some((v) => v.squad.id === link.squad)) switchSquad(link.squad);
  }, [link.squad, squadViews, switchSquad]);
  const [nudged, setNudged] = useState<{ play_date: string; target: string }[]>([]);
  const [openNudge, setOpenNudge] = useState<string | null>(link.date);

  const days = useMemo(() => weekDays(sunday), [sunday]);
  const from = toISODate(days[0]);
  const to = toISODate(days[days.length - 1]);
  const today = toISODate(new Date());
  // Re-check the 5:00am lock every minute while the screen is open.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60 * 1000);
    return () => clearInterval(t);
  }, []);
  // Before migration 005 runs there are no squads: everyone shares one list, like before.
  const hasSquads = squads.length > 0;

  const key = `week:${gid}:${from}`;
  const combinedKey = `combined:${gid}:${from}`;
  const load = useCallback(async () => {
    if (!gid) return;
    const [{ data, error }, combined] = await Promise.all([
      supabase
        .from("day_rsvps")
        .select("*")
        .eq("group_id", gid)
        .gte("play_date", from)
        .lte("play_date", to)
        .order("updated_at"),
      supabase.from("combined_days").select("play_date").eq("group_id", gid).gte("play_date", from).lte("play_date", to),
    ]);
    if (error) setError(error.message);
    if (!error) setRsvps(remember(key, (data ?? []) as DayRsvp[]));
    // Before migration 007 there is no nudges table; nobody has been nudged.
    const n = await supabase.from("nudges").select("play_date, target").eq("group_id", gid).gte("play_date", from).lte("play_date", to);
    if (!n.error) setNudged((n.data ?? []) as { play_date: string; target: string }[]);
    if (!combined.error) setCombinedDays(remember(combinedKey, (combined.data ?? []).map((r) => r.play_date as string)));
    setLoaded(true);
  }, [gid, key, combinedKey, from, to]);

  useEffect(() => {
    if (!gid) return;
    setRsvps(cached<DayRsvp[]>(key) ?? []);
    setCombinedDays(cached<string[]>(combinedKey) ?? []);
    load();
    // Apply other people's taps as they happen, without reloading the whole week.
    const ch = supabase
      .channel(`rsvps-${gid}-${from}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "day_rsvps" }, (p) => {
        const row = (p.eventType === "DELETE" ? p.old : p.new) as DayRsvp;
        if (!row?.play_date || row.play_date < from || row.play_date > to) return;
        if (row.group_id && row.group_id !== gid) return;
        setRsvps((prev) => {
          const rest = prev.filter((r) => !(r.play_date === row.play_date && r.user_id === row.user_id));
          const next = p.eventType === "DELETE" ? rest : [...rest, row];
          next.sort((a, b) => a.updated_at.localeCompare(b.updated_at));
          return remember(key, next);
        });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "combined_days" }, () => load())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "nudges" }, () => load())
      .subscribe((status) => {
        // After a dropped connection (phone asleep, signal lost), catch up once.
        if (status === "SUBSCRIBED") load();
      });
    // Coming back to the app after it was in the background: refresh.
    const onShow = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      supabase.removeChannel(ch);
    };
  }, [gid, key, combinedKey, from, to, load]);

  // First visit: open on today. Coming back from another tab: return to where you were.
  useLayoutEffect(() => {
    if (scrolled.current) return;
    if (link.date && loaded) {
      scrolled.current = true;
      todayRef.current?.scrollIntoView({ block: "start" });
    } else if (savedScroll !== null && !link.date) {
      scrolled.current = true;
      window.scrollTo(0, savedScroll);
    } else if (loaded) {
      scrolled.current = true;
      todayRef.current?.scrollIntoView({ block: "start" });
    }
  }, [loaded]);
  useEffect(() => {
    const save = () => (savedScroll = window.scrollY);
    window.addEventListener("scroll", save, { passive: true });
    return () => window.removeEventListener("scroll", save);
  }, []);

  async function setStatus(date: string, status: "in" | "out", guest: boolean) {
    const mineRow = rsvps.find((r) => r.play_date === date && r.user_id === myId);
    // Tapping the same answer again must not move you to the back of the line.
    if (mineRow?.status === status) return;
    navigator.vibrate?.(10);
    setError(null);
    // Saying Out keeps you on the list you were on; saying In puts you on the list you're looking at.
    const squadId = status === "out" && mineRow?.squad_id ? mineRow.squad_id : (squad?.id ?? null);
    const row = { group_id: gid, play_date: date, user_id: myId, status, ...(hasSquads ? { squad_id: squadId } : {}) };
    // Show the change right away (the server sets the real time and guest flag), then save it.
    setRsvps((prev) =>
      remember(key, [
        ...prev.filter((r) => !(r.play_date === date && r.user_id === myId)),
        { ...row, guest: status === "in" && guest, updated_at: new Date().toISOString() },
      ]),
    );
    const { error } = await supabase.from("day_rsvps").upsert(row, { onConflict: "group_id,play_date,user_id" });
    if (error) {
      setError(error.message);
      load(); // put the screen back the way the server has it
    } else {
      load(); // pick up the server's time and guest flag
      reportCourtChange(gid, date, mineRow?.status === "in" && status === "out");
    }
  }

  const [nudging, setNudging] = useState<string | null>(null);
  async function nudge(date: string, target: string, listSquad: string | null) {
    if (!listSquad) return;
    setNudging(date + target);
    setError(null);
    const { data, error } = await supabase.rpc("nudge", { g: gid, d: date, target, s: listSquad });
    if (error) setError(error.message);
    else {
      navigator.vibrate?.(10);
      setNudged((prev) => [...prev, { play_date: date, target }]);
      sendNudge(Number(data));
    }
    setNudging(null);
  }

  async function setCombined(date: string, on: boolean) {
    const verb = on ? "Combine both squads" : "Split the squads again";
    if (!confirm(`${verb} on ${dayLabel(new Date(`${date}T12:00:00`))}? Everyone signed up keeps their spot.`)) return;
    setBusyDay(date);
    setError(null);
    const { error } = await supabase.rpc(on ? "combine_day" : "uncombine_day", { g: gid, d: date });
    if (error) setError(error.message);
    await load();
    if (!error) reportCourtChange(gid, date, false, on ? "combined" : "split");
    setBusyDay(null);
  }

  const firstName = (id: string) => members[id]?.full_name.split(" ")[0] || "Member";
  const squadName = (id: string | null | undefined) => squads.find((s) => s.id === id)?.name ?? "";
  const otherSquads = squads.filter((s) => s.id !== squad?.id);

  if (hasSquads && squadViews.length === 0) {
    return (
      <main className="page">
        <header className="topbar">
          <div className="topbar-title">
            <h1>Courts</h1>
            <ClubName />
          </div>
        </header>
        <SquadPicker />
      </main>
    );
  }

  return (
    <main className="page">
      <header className="topbar">
        <button className="icon-btn" onClick={() => setSunday(addDays(sunday, -7))} aria-label="Previous week">
          ‹
        </button>
        <div className="topbar-title">
          <h1>Courts</h1>
          <ClubName />
          <span className="muted block">
            {rangeLabel(days[0], days[days.length - 1])} · {COURT_TIME_LABEL}
          </span>
        </div>
        <button className="icon-btn" onClick={() => setSunday(addDays(sunday, 7))} aria-label="Next week">
          ›
        </button>
      </header>
      <SquadSwitcher />
      {toISODate(sunday) !== toISODate(startOfWeek(new Date())) && (
        <button className="link-btn" onClick={() => setSunday(startOfWeek(new Date()))}>
          Jump to this week
        </button>
      )}
      {error && <p className="error">{error}</p>}
      {(push === "off" || push === "needs-install") && (
        <Link href="/profile" className="alert-banner">
          🔔 Turn on notifications for court updates and chat →
        </Link>
      )}

      {days.map((d) => {
        const iso = toISODate(d);
        const past = iso < today;
        // From 5:00am Denver on the day (and on past days) In/Out is closed; the database refuses changes too.
        const locked = dayLocked(iso, now);
        const combined = combinedDays.includes(iso);
        const dayRows = rsvps.filter((r) => r.play_date === iso);
        const lineup: Lineup =
          hasSquads && squad ? dayLineup(dayRows, squad.id, combined) : buildLineup(dayRows, {});
        const listRows = hasSquads && squad && !combined ? dayRows.filter((r) => r.squad_id === squad.id) : dayRows;
        const ins = lineup.courts.flat().length + lineup.waiting.length;
        const outs = listRows.filter((r) => r.status === "out");
        const guests = new Set(combined ? [] : listRows.filter((r) => r.guest).map((r) => r.user_id));
        const mineRow = dayRows.find((r) => r.user_id === myId);
        const mine = mineRow?.status;
        // On another squad's list that day (not combined): you can only say Out here.
        const elsewhere =
          hasSquads && !combined && mine === "in" && mineRow?.squad_id && mineRow.squad_id !== squad?.id
            ? squadName(mineRow.squad_id)
            : null;
        const check =
          hasSquads && squad ? canSignUp({ squad, mySquadIds, squads, combined }) : ({ ok: true, guest: false } as const);
        const listMembers = new Set(
          squadMembers
            .filter((m) => m.status === "approved" && (combined || !hasSquads || m.squad_id === squad?.id))
            .map((m) => m.user_id),
        );
        const answered = new Set(dayRows.map((r) => r.user_id));
        const noAnswer = Object.values(members).filter(
          (p) => !answered.has(p.id) && (!hasSquads || listMembers.has(p.id)),
        );
        // Say which list a tap puts you on, when there's more than one squad.
        const signLabel = hasSquads && squad && squads.length > 1 ? (combined ? " · both" : ` · ${squad.name}`) : "";
        const canChange = isAdmin && hasSquads && squads.length > 1 && canUndoCombine(iso, now);
        // Nudges: approved members of this list (both squads on a combined day) who haven't answered.
        const listSquadId = hasSquads ? (squad?.id ?? null) : null;
        const candidates =
          listSquadId && !past && !locked && nudgeDateOpen(iso, now) && !(viewOnly && !combined)
            ? nudgeCandidates({ rows: dayRows, squadMembers, squadId: listSquadId, combined, myId }).filter((id) => members[id])
            : [];
        const need = courtNeed(ins);
        const canNudge = candidates.length > 0;

        return (
          <section
            key={iso}
            ref={iso === (link.date ?? today) ? todayRef : undefined}
            className={`day ${iso === today ? "today" : ""} ${past ? "past" : ""}`}
          >
            <article className={`card optin ${combined ? "combined" : ""}`}>
              {combined && hasSquads && (
                <div className="combined-banner">
                  Combined with {otherSquads.map((s) => s.name).join(", ")}: one list for both squads
                </div>
              )}
              <div className="optin-top">
                <div>
                  <h2>
                    {dayLabel(d)}
                    {iso === today && <span className="pill">Today</span>}
                  </h2>
                  <div className="muted small">{COURT_TIME_LABEL}</div>
                  {hasSquads && squad && (
                    <span className={`squad-chip ${combined ? "both" : `s-${squad.slug}`}`}>
                      {combined ? "Both squads" : `${squad.name} list`}
                    </span>
                  )}
                </div>
                <div className={`optin-count ${ins === 0 ? "zero" : ""}`}>
                  <strong>{lineup.courts.length}</strong>
                  <small>{lineup.courts.length === 1 ? "court" : "courts"} full</small>
                </div>
              </div>

              <CourtStatus count={ins} past={past} />

              {(!past || ins > 0) && (
                <div className="courts">
                  {courtsFor(ins).map((filled, i) => (
                    <div key={i} className={`court ${filled === COURT_SIZE ? "full" : ""}`}>
                      <div className="court-pips">
                        {Array.from({ length: COURT_SIZE }, (_, k) => (
                          <span key={k} className={k < filled ? "pip on" : "pip"} />
                        ))}
                      </div>
                      <div className="court-label">
                        Court {i + 1} · {filled === COURT_SIZE ? "full" : `${filled}/${COURT_SIZE}`}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {ins > 0 && (
                <PlayerList
                  lineup={lineup}
                  past={past}
                  render={(id, n) => (
                    <Link key={id} href={`/members?u=${id}`} className="roster-item">
                      <span className="order-wrap">
                        <Avatar profile={members[id]} size={36} />
                        <span className="order">{n}</span>
                      </span>
                      <span>{firstName(id)}</span>
                      {guests.has(id) && <span className="tag guest">Guest</span>}
                    </Link>
                  )}
                />
              )}

              {!past && locked && (
                <p className="locked-note">🔒 Locked at 5:00am. Sign-ups for today can&apos;t change now.</p>
              )}
              {!locked && elsewhere && (
                <p className="muted small">You&apos;re in on the {elsewhere} list this day. Tap Out there to switch.</p>
              )}
              {!locked && !elsewhere && check.ok && check.guest && mine !== "in" && (
                <p className="muted small">You&apos;d join as a guest. Squad members who sign up later go ahead of guests.</p>
              )}
              {!locked && !check.ok && !elsewhere && <p className="muted small">{check.reason}</p>}
              {!locked && !(viewOnly && !combined && mine !== "in") && (
                <div className="inout">
                  <button
                    className={`in ${mine === "in" && !elsewhere ? "on" : ""}`}
                    disabled={!check.ok || Boolean(elsewhere)}
                    onClick={() => check.ok && setStatus(iso, "in", check.guest)}
                  >
                    {mine === "in" && !elsewhere
                      ? `✓ I'm in${signLabel}`
                      : check.ok && check.guest
                        ? "In as guest"
                        : `In${signLabel}`}
                  </button>
                  <button
                    className={`out ${mine === "out" ? "on" : ""}`}
                    onClick={() => setStatus(iso, "out", false)}
                  >
                    {mine === "out" ? "✕ I'm out" : "Out"}
                  </button>
                </div>
              )}

              {outs.length > 0 && (
                <div className="who-line">
                  <b>Out:</b> {outs.map((r) => firstName(r.user_id)).join(", ")}
                </div>
              )}
              {!locked && noAnswer.length > 0 && !canNudge && (
                <div className="who-line">
                  <b>No answer yet:</b> {noAnswer.map((p) => p.full_name.split(" ")[0] || "Member").join(", ")}
                </div>
              )}
              {canNudge && (
                <div className={`nudge-box ${openNudge === iso ? "open" : ""}`}>
                  <button
                    className="nudge-toggle"
                    aria-expanded={openNudge === iso}
                    onClick={() => setOpenNudge(openNudge === iso ? null : iso)}
                  >
                    <span>
                      <b>Fill court {need.court}</b>
                      <span className="muted">
                        {" "}
                        · {candidates.length} {candidates.length === 1 ? "hasn't" : "haven't"} answered
                      </span>
                    </span>
                    <span className="nudge-chev" aria-hidden>
                      ›
                    </span>
                  </button>
                  {openNudge === iso && (
                    <ul className="nudge-list">
                      {candidates.map((id) => {
                        const done = nudged.some((n) => n.play_date === iso && n.target === id);
                        return (
                          <li key={id}>
                            <Link href={`/members?u=${id}`} className="nudge-who">
                              <Avatar profile={members[id]} size={34} />
                              <span>{members[id]?.full_name || "Member"}</span>
                            </Link>
                            {done ? (
                              <span className="nudge-done">Nudged ✓</span>
                            ) : (
                              <button
                                className="nudge-btn"
                                disabled={nudging !== null}
                                onClick={() => nudge(iso, id, listSquadId)}
                              >
                                {nudging === iso + id ? "…" : "Nudge"}
                              </button>
                            )}
                          </li>
                        );
                      })}
                      <li className="nudge-note muted small">
                        They get one alert: &quot;Court {need.court} needs {need.need} more.&quot; One nudge per person a day.
                      </li>
                    </ul>
                  )}
                </div>
              )}

              <div className="day-foot">
                {!(viewOnly && !combined) && (
                  <Link className="link-btn" href={chatHref(dayRoom(iso, squad?.id ?? null, combined || !hasSquads))}>
                    💬 Chat about this day
                  </Link>
                )}
                {canChange && (
                  <button
                    className="link-btn admin-btn"
                    disabled={busyDay === iso}
                    onClick={() => setCombined(iso, !combined)}
                  >
                    {combined ? "Undo combine" : "Combine squads"}
                  </button>
                )}
              </div>
            </article>
          </section>
        );
      })}

      <button className="btn ghost full" onClick={() => setSunday(addDays(sunday, 7))}>
        Next week ›
      </button>
    </main>
  );
}

/** How many spots are taken on each court, always ending with a court that has open spots. */
function courtsFor(count: number): number[] {
  const courts: number[] = [];
  for (let left = count; left > 0; left -= COURT_SIZE) courts.push(Math.min(left, COURT_SIZE));
  if (courts.length === 0 || courts[courts.length - 1] === COURT_SIZE) courts.push(0);
  return courts;
}

function CourtStatus({ count, past }: { count: number; past: boolean }) {
  const full = Math.floor(count / COURT_SIZE);
  const need = COURT_SIZE - (count % COURT_SIZE);
  const next = full + 1;
  if (past) {
    return (
      <p className="court-status done">
        {count === 0 ? "Nobody played" : `${count} played · ${full} full ${full === 1 ? "court" : "courts"}`}
      </p>
    );
  }
  if (count === 0) {
    return <p className="court-status">Need {COURT_SIZE} to fill the first court</p>;
  }
  return (
    <p className={`court-status ${need === 1 ? "close" : ""}`}>
      {count} in · <strong>need {need} more</strong> to fill court {next}
    </p>
  );
}

/** First come, first served: the earliest players fill full courts; the rest wait for the next court to fill. */
function PlayerList({
  lineup,
  past,
  render,
}: {
  lineup: Lineup;
  past: boolean;
  render: (id: string, n: number) => React.ReactNode;
}) {
  const playing = lineup.courts.flat();
  const onCourt = playing.length;
  const waiting = lineup.waiting;
  return (
    <div className="players">
      {playing.length > 0 && (
        <div className="player-group">
          <div className="group-label on">
            {past ? "Played" : "On a full court"} · {playing.length}
          </div>
          <div className="roster">{playing.map((id, i) => render(id, i + 1))}</div>
        </div>
      )}
      {waiting.length > 0 && (
        <div className="player-group">
          <div className="group-label wait">
            {past
              ? "Signed up, court didn't fill"
              : `Waiting · ${waiting.length}`}
          </div>
          <div className="roster">{waiting.map((id, i) => render(id, onCourt + i + 1))}</div>
        </div>
      )}
    </div>
  );
}
