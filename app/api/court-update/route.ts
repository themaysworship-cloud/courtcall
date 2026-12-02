import { NextResponse } from "next/server";
import { adminClient, requestUser, sendPush, type PushMessage } from "@/lib/server";
import { planCourtAlerts } from "@/lib/alerts";
import { dayChangeAlertKey, dropAlertKey } from "@/lib/alertKeys";
import { COURT_SIZE, COURT_TIME_LABEL } from "@/lib/config";
import type { DayRsvp } from "@/lib/types";

export const runtime = "nodejs";

/**
 * Called by the app after someone taps In or Out, or an admin combines or splits a day.
 * Works out each squad's courts (or the one shared list on a combined day), compares them with who
 * has already been told, and sends phone notifications:
 *  - "You're on a full court" to anyone who just made it onto one.
 *  - "A squad member took your spot" to a guest pushed back to waiting.
 *  - "Your court needs a player" to anyone whose court broke up.
 *  - "X dropped out" to everyone else still in on that list (once per Out).
 *  - "Both squads are playing together" to everyone in either squad when a day is combined (or split).
 */
export async function POST(req: Request) {
  const admin = adminClient();
  if (!admin) return NextResponse.json({ skipped: "notifications not configured" });

  const { date, dropped, groupId, event } = (await req.json().catch(() => ({}))) as {
    date?: string;
    dropped?: boolean;
    groupId?: string;
    event?: "combined" | "split";
  };
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "bad date" }, { status: 400 });
  }

  // Only signed-in members can trigger this.
  const actor = await requestUser(admin, req);
  if (!actor) return NextResponse.json({ error: "not signed in" }, { status: 401 });

  // Older copies of the app don't send a group: they are the club.
  let gid = groupId;
  if (!gid) {
    const { data: g } = await admin.from("groups").select("id").eq("slug", "ballers").single();
    gid = g?.id as string | undefined;
  }
  if (!gid) return NextResponse.json({ error: "no group" }, { status: 400 });
  const { data: membership } = await admin
    .from("group_members")
    .select("user_id, role")
    .eq("group_id", gid)
    .eq("user_id", actor)
    .eq("status", "approved")
    .maybeSingle();
  if (!membership) return NextResponse.json({ error: "not in this group" }, { status: 403 });

  const [{ data: rsvps }, { data: squadRows }, { data: combinedRow }, { data: notices }] = await Promise.all([
    admin.from("day_rsvps").select("*").eq("group_id", gid).eq("play_date", date).order("updated_at"),
    admin.from("squads").select("id, name").eq("group_id", gid).order("sort"),
    admin.from("combined_days").select("created_at").eq("group_id", gid).eq("play_date", date).maybeSingle(),
    admin.from("court_notices").select("user_id").eq("group_id", gid).eq("play_date", date),
  ]);
  const rows = (rsvps ?? []) as DayRsvp[];
  const squads = (squadRows ?? []) as { id: string; name: string }[];
  const combined = Boolean(combinedRow);
  const plan = planCourtAlerts({
    rows,
    squadIds: squads.map((s) => s.id),
    combined,
    told: new Set((notices ?? []).map((n) => n.user_id as string)),
    actor,
  });

  // Claim the change first so two requests at once don't double-send.
  let claimed = new Set<string>();
  if (plan.claim.length) {
    const { data } = await admin
      .from("court_notices")
      .upsert(
        plan.claim.map((user_id) => ({ group_id: gid, play_date: date, user_id })),
        { onConflict: "group_id,play_date,user_id", ignoreDuplicates: true },
      )
      .select("user_id");
    claimed = new Set((data ?? []).map((r) => r.user_id as string));
  }
  let released = new Set<string>();
  if (plan.release.length) {
    const { data } = await admin
      .from("court_notices")
      .delete()
      .eq("group_id", gid)
      .eq("play_date", date)
      .in("user_id", plan.release)
      .select("user_id");
    released = new Set((data ?? []).map((r) => r.user_id as string));
  }
  const toFull = plan.madeCourt.filter((id) => claimed.has(id));
  const toGuest = plan.guestBumped.filter((id) => released.has(id));
  const toBroke = plan.courtBroke.filter((id) => released.has(id));

  const day = dayName(date);
  const listOf = (id: string) =>
    combined || !squads.length ? "all" : (rows.find((r) => r.user_id === id)?.squad_id ?? "");
  const lineLine = (id: string) => {
    const l = plan.lists.get(listOf(id));
    if (!l) return "";
    const ins = l.courts.flat().length + l.waiting.length;
    return l.waiting.length === 0
      ? `${ins} in, every court is full.`
      : `${ins} in, need ${COURT_SIZE - l.waiting.length} more to fill court ${l.courts.length + 1}.`;
  };

  // Someone who was in just dropped out: tell everyone still in on the same list.
  let toDropNotice: string[] = [];
  let dropperName = "Someone";
  if (dropped && !event) {
    const mine = rows.find((r) => r.user_id === actor);
    const recent = mine && Date.now() - new Date(mine.updated_at).getTime() < 2 * 60 * 1000;
    // One alert per Out: the key is the server time of this Out, so a resend or a second request can't repeat it.
    if (mine?.status === "out" && recent && (await claim(admin, dropAlertKey(gid, date, actor, mine.updated_at)))) {
      const myList = listOf(actor);
      const skip = new Set([...toFull, ...toGuest, ...toBroke, actor]);
      toDropNotice = rows
        .filter((r) => r.status === "in" && !skip.has(r.user_id) && listOf(r.user_id) === myList)
        .map((r) => r.user_id);
      const { data: p } = await admin.from("profiles").select("full_name").eq("id", actor).single();
      dropperName = (p?.full_name as string | undefined)?.split(" ")[0] || "Someone";
    }
  }

  const messages: PushMessage[] = [
    ...toFull.map((user_id) => ({
      user_id,
      title: "You're on a full court!",
      body: `${day}, ${COURT_TIME_LABEL}. See you there!`,
    })),
    ...toGuest.map((user_id) => ({
      user_id,
      title: "A squad member took your spot",
      body: `${day}: you're back on the waitlist as a guest. You'll move up if another court fills.`,
    })),
    ...toBroke.map((user_id) => ({
      user_id,
      title: "Your court needs a player",
      body: `Someone dropped out for ${day}. ${lineLine(user_id)}`,
    })),
    ...toDropNotice.map((user_id) => ({
      user_id,
      title: `${dropperName} dropped out`,
      body: `${day}, ${COURT_TIME_LABEL}. ${lineLine(user_id)}`,
    })),
  ];

  // Combine or split: one alert to everyone in either squad (only from an admin, only right after the change).
  if (event && squads.length) {
    const isAdmin =
      membership.role === "admin" ||
      Boolean((await admin.from("app_owners").select("user_id").eq("user_id", actor).maybeSingle()).data);
    // One alert per real change: the newest logged combine or split for this day, made in the last 2 minutes,
    // matching the day as it is now, and not already announced.
    const { data: change } = await admin
      .from("day_changes")
      .select("id, kind, changed_at")
      .eq("group_id", gid)
      .eq("play_date", date)
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();
    const fresh =
      Boolean(change) &&
      change!.kind === event &&
      (event === "combined") === combined &&
      Date.now() - Date.parse(change!.changed_at as string) < 2 * 60 * 1000;
    if (isAdmin && fresh && (await claim(admin, dayChangeAlertKey(change!.id as number)))) {
      const { data: sm } = await admin
        .from("squad_members")
        .select("user_id")
        .eq("status", "approved")
        .in(
          "squad_id",
          squads.map((s) => s.id),
        );
      const already = new Set(messages.map((m) => m.user_id));
      const everyone = [...new Set((sm ?? []).map((r) => r.user_id as string))].filter(
        (id) => id !== actor && !already.has(id),
      );
      for (const user_id of everyone) {
        messages.push(
          event === "combined"
            ? {
                user_id,
                title: "Both squads are playing together",
                body: `${day}, ${COURT_TIME_LABEL}: ${squads.map((s) => s.name).join(" and ")} share one sign-up list.`,
              }
            : {
                user_id,
                title: "Squads are split again",
                body: `${day}: each squad has its own list again. Everyone signed up kept their spot.`,
              },
        );
      }
    }
  }

  if (!messages.length) return NextResponse.json({ sent: 0 });
  const sent = await sendPush(
    admin,
    messages.map((m) => ({ ...m, tag: `court-${gid}-${date}`, url: `/week?g=${gid}` })),
  );
  return NextResponse.json({ sent });
}

/** True only the first time this alert key is claimed. If the check fails, send nothing rather than risk repeats. */
async function claim(admin: NonNullable<ReturnType<typeof adminClient>>, key: string): Promise<boolean> {
  const { data, error } = await admin.rpc("claim_alert", { k: key });
  return !error && data === true;
}

function dayName(date: string) {
  return new Date(date + "T12:00:00Z").toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
