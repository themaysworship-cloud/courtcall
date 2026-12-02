import { NextResponse } from "next/server";
import { adminClient, requestUser, sendPush } from "@/lib/server";
import { isClubAdmin } from "@/lib/serverClub";

export const runtime = "nodejs";

/** Called by the admin who just approved someone: tell the new member they're in (once). */
export async function POST(req: Request) {
  const admin = adminClient();
  if (!admin) return NextResponse.json({ skipped: "notifications not configured" });
  const actor = await requestUser(admin, req);
  if (!actor) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const { groupId, userId } = (await req.json().catch(() => ({}))) as { groupId?: string; userId?: string };
  if (!groupId || !userId) return NextResponse.json({ error: "missing details" }, { status: 400 });
  if (!(await isClubAdmin(admin, groupId, actor))) return NextResponse.json({ error: "admins only" }, { status: 403 });

  const { data: row } = await admin
    .from("group_members")
    .select("status, approved_at")
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!row || row.status !== "approved" || !row.approved_at) return NextResponse.json({ sent: 0 });
  const { data: first } = await admin.rpc("claim_alert", { k: `approved:${groupId}:${userId}:${row.approved_at}` });
  if (first !== true) return NextResponse.json({ sent: 0 });
  const { data: club } = await admin.from("groups").select("name").eq("id", groupId).single();
  const sent = await sendPush(admin, [
    {
      user_id: userId,
      title: `You're in ${club?.name ?? "the club"}`,
      body: "An admin approved you. Tap to see the courts and say hi.",
      tag: `approved-${groupId}`,
      url: `/week?g=${groupId}`,
    },
  ]);
  return NextResponse.json({ sent });
}
