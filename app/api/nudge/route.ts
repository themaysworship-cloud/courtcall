import { NextResponse } from "next/server";
import { adminClient, requestUser, sendPush } from "@/lib/server";
import { firstName } from "@/lib/serverClub";
import { dayLineup, buildLineup } from "@/lib/lineup";
import { nudgeText, nudgeUrl, startLabel } from "@/lib/nudge";
import { COURT_TIME_LABEL } from "@/lib/config";
import type { DayRsvp } from "@/lib/types";

export const runtime = "nodejs";

/**
 * Sends the alert for a nudge. The database already checked the nudge and the one-per-day limit
 * (public.nudge); this only sends it, once, for the person who made it, right after they made it.
 */
export async function POST(req: Request) {
  const admin = adminClient();
  if (!admin) return NextResponse.json({ skipped: "notifications not configured" });
  const actor = await requestUser(admin, req);
  if (!actor) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const { id } = (await req.json().catch(() => ({}))) as { id?: number };
  if (!id) return NextResponse.json({ error: "missing nudge" }, { status: 400 });

  const { data: n } = await admin.from("nudges").select("*").eq("id", id).maybeSingle();
  if (!n || n.sent_by !== actor || Date.now() - new Date(n.sent_at).getTime() > 2 * 60 * 1000) {
    return NextResponse.json({ sent: 0 });
  }
  const { data: first } = await admin.rpc("claim_alert", { k: `nudge:${id}` });
  if (first !== true) return NextResponse.json({ sent: 0 });

  const gid = n.group_id as string;
  const date = n.play_date as string;
  const squadId = (n.squad_id as string | null) ?? null;
  const [{ data: rows }, { data: combinedRow }, { data: who }] = await Promise.all([
    admin.from("day_rsvps").select("*").eq("group_id", gid).eq("play_date", date).order("updated_at"),
    admin.from("combined_days").select("play_date").eq("group_id", gid).eq("play_date", date).maybeSingle(),
    admin.from("profiles").select("full_name").eq("id", actor).single(),
  ]);
  const list = (rows ?? []) as DayRsvp[];
  const lineup = squadId ? dayLineup(list, squadId, Boolean(combinedRow)) : buildLineup(list, {});
  const count = lineup.courts.flat().length + lineup.waiting.length;
  const sent = await sendPush(admin, [
    {
      user_id: n.target as string,
      title: `${firstName(who?.full_name as string)} nudged you`,
      body: nudgeText({ count, date, start: startLabel(COURT_TIME_LABEL) }),
      tag: `nudge-${gid}-${date}`,
      url: nudgeUrl({ groupId: gid, date, squadId }),
    },
  ]);
  return NextResponse.json({ sent });
}
