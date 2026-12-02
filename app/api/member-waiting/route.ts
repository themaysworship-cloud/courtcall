import { NextResponse } from "next/server";
import { adminClient, requestUser, sendPush } from "@/lib/server";
import { clubAdminIds } from "@/lib/serverClub";

export const runtime = "nodejs";

/** Called right after someone uses an invite code: tell the club's admins someone is waiting (once per join). */
export async function POST(req: Request) {
  const admin = adminClient();
  if (!admin) return NextResponse.json({ skipped: "notifications not configured" });
  const actor = await requestUser(admin, req);
  if (!actor) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const { groupId } = (await req.json().catch(() => ({}))) as { groupId?: string };
  if (!groupId) return NextResponse.json({ error: "missing club" }, { status: 400 });

  const { data: row } = await admin
    .from("group_members")
    .select("status, joined_at")
    .eq("group_id", groupId)
    .eq("user_id", actor)
    .maybeSingle();
  if (!row || row.status !== "pending") return NextResponse.json({ sent: 0 });
  const { data: first } = await admin.rpc("claim_alert", { k: `waiting:${groupId}:${actor}:${row.joined_at}` });
  if (first !== true) return NextResponse.json({ sent: 0 });

  const [{ data: who }, { data: club }, ids] = await Promise.all([
    admin.from("profiles").select("full_name").eq("id", actor).single(),
    admin.from("groups").select("name").eq("id", groupId).single(),
    clubAdminIds(admin, groupId),
  ]);
  const name = (who?.full_name as string | undefined)?.trim() || "Someone new";
  const sent = await sendPush(
    admin,
    ids
      .filter((id) => id !== actor)
      .map((user_id) => ({
        user_id,
        title: "Waiting for approval",
        body: `${name} wants to join ${club?.name ?? "the club"}. Tap to review.`,
        tag: `waiting-${groupId}`,
        url: `/members?g=${groupId}`,
      })),
  );
  return NextResponse.json({ sent });
}
