import { NextResponse } from "next/server";
import { adminClient, requestUser, sendPush } from "@/lib/server";
import { canSeeRoom, chatHref } from "@/lib/rooms";
import { chatAlertKey } from "@/lib/alertKeys";
import type { Squad } from "@/lib/types";

export const runtime = "nodejs";

/**
 * Called by the app right after someone sends a chat message.
 * Only people who can see the room are alerted (club chat: everyone; squad chat: that squad).
 * Club and squad chat: everyone who can see it with chat alerts on.
 * A day's chat: people who can see it and are In on that list that day, or have posted in that chat.
 */
export async function POST(req: Request) {
  const admin = adminClient();
  if (!admin) return NextResponse.json({ skipped: "notifications not configured" });
  const actor = await requestUser(admin, req);
  if (!actor) return NextResponse.json({ error: "not signed in" }, { status: 401 });

  const { id } = (await req.json().catch(() => ({}))) as { id?: number };
  if (!id) return NextResponse.json({ error: "missing message" }, { status: 400 });

  const { data: msg } = await admin.from("messages").select("*").eq("id", id).single();
  // Only the author can announce their own fresh message (the database sets the time), and only once.
  if (!msg || msg.user_id !== actor || Date.now() - new Date(msg.created_at).getTime() > 2 * 60 * 1000) {
    return NextResponse.json({ sent: 0 });
  }
  const { data: first, error: claimError } = await admin.rpc("claim_alert", { k: chatAlertKey(msg.id as number) });
  if (claimError || first !== true) return NextResponse.json({ sent: 0 });

  const room = msg.room as string;
  const gid = msg.group_id as string;
  const squadId = (msg.squad_id as string | null) ?? null;
  const [{ data: inGroup }, { data: groupRow }, { data: squadRows }] = await Promise.all([
    admin.from("group_members").select("user_id").eq("group_id", gid).eq("status", "approved"),
    admin.from("groups").select("name").eq("id", gid).single(),
    admin.from("squads").select("*").eq("group_id", gid),
  ]);
  const squads = (squadRows ?? []) as Squad[];
  const { data: sm } = squads.length
    ? await admin
        .from("squad_members")
        .select("squad_id, user_id")
        .eq("status", "approved")
        .in(
          "squad_id",
          squads.map((s) => s.id),
        )
    : { data: [] };
  const squadsOf = (id: string) => (sm ?? []).filter((r) => r.user_id === id).map((r) => r.squad_id as string);
  const ref = { room, squadId };
  const memberIds = (inGroup ?? [])
    .map((r) => r.user_id as string)
    .filter((id) => canSeeRoom(squads, squadsOf(id), ref));
  const { data: people } = await admin.from("profiles").select("id, full_name, chat_alerts").in("id", memberIds);
  const groupName = (groupRow?.name as string | undefined) ?? "Group chat";
  const author = (people ?? []).find((p) => p.id === actor);
  let recipients = (people ?? []).filter((p) => p.id !== actor && p.chat_alerts !== false).map((p) => p.id as string);

  const squadName = squads.find((s) => s.id === squadId)?.name;
  let where = room === "squad" && squadName ? `${squadName} chat` : groupName;
  if (room.startsWith("day-")) {
    const date = room.slice(4);
    const insQ = admin.from("day_rsvps").select("user_id").eq("group_id", gid).eq("play_date", date).eq("status", "in");
    const postersQ = admin.from("messages").select("user_id").eq("group_id", gid).eq("room", room);
    const [{ data: ins }, { data: posters }] = await Promise.all([
      // A squad's day chat is about that squad's list; a shared (combined) day chat is about everyone.
      squadId ? insQ.eq("squad_id", squadId) : insQ,
      squadId ? postersQ.eq("squad_id", squadId) : postersQ.is("squad_id", null),
    ]);
    const involved = new Set([...(ins ?? []), ...(posters ?? [])].map((r) => r.user_id as string));
    recipients = recipients.filter((r) => involved.has(r));
    where = new Date(date + "T12:00:00Z").toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  }

  const name = (author?.full_name as string | undefined)?.split(" ")[0] || "Someone";
  const text = (msg.body as string).trim();
  const body = msg.image_url ? (text ? `📷 ${text}` : "📷 Sent a photo") : text;
  const sent = await sendPush(
    admin,
    recipients.map((user_id) => ({
      user_id,
      title: `${name} · ${where}`,
      body: body.length > 140 ? body.slice(0, 137) + "…" : body,
      tag: `chat-${gid}-${room}`,
      url: `${chatHref(ref)}&g=${gid}`,
    })),
  );
  return NextResponse.json({ sent });
}
