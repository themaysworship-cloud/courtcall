import { NextResponse } from "next/server";
import { adminClient, requestUser, sendPush } from "@/lib/server";
import { dmAlertKey, dmPreview } from "@/lib/dm";

export const runtime = "nodejs";

/**
 * Called right after someone sends a 1 on 1 message. The other person gets one alert per conversation
 * until they open it, so a burst of lines doesn't buzz their phone over and over. Muted or blocked: no alert.
 */
export async function POST(req: Request) {
  const admin = adminClient();
  if (!admin) return NextResponse.json({ skipped: "notifications not configured" });
  const actor = await requestUser(admin, req);
  if (!actor) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const { id } = (await req.json().catch(() => ({}))) as { id?: number };
  if (!id) return NextResponse.json({ error: "missing message" }, { status: 400 });

  const { data: m } = await admin.from("dm_messages").select("*").eq("id", id).maybeSingle();
  if (!m || m.sender !== actor || Date.now() - new Date(m.created_at).getTime() > 2 * 60 * 1000) {
    return NextResponse.json({ sent: 0 });
  }
  const { data: t } = await admin.from("dm_threads").select("*").eq("id", m.thread_id).single();
  if (!t) return NextResponse.json({ sent: 0 });
  const other = (t.user_a === actor ? t.user_b : t.user_a) as string;
  const [{ data: mute }, { data: block }, { data: read }, { data: who }] = await Promise.all([
    admin.from("dm_mutes").select("user_id").eq("user_id", other).eq("thread_id", t.id).maybeSingle(),
    admin.from("dm_blocks").select("blocker").eq("blocker", other).eq("blocked", actor).maybeSingle(),
    admin.from("dm_reads").select("last_read_at").eq("thread_id", t.id).eq("user_id", other).maybeSingle(),
    admin.from("profiles").select("full_name").eq("id", actor).single(),
  ]);
  if (mute || block) return NextResponse.json({ sent: 0 });
  const { data: first } = await admin.rpc("claim_alert", {
    k: dmAlertKey(t.id as string, other, (read?.last_read_at as string | undefined) ?? "never"),
  });
  if (first !== true) return NextResponse.json({ sent: 0 });

  const body = dmPreview({ last_body: m.body as string, last_has_photo: Boolean(m.image_path), last_sender: actor }, other);
  const sent = await sendPush(admin, [
    {
      user_id: other,
      title: (who?.full_name as string | undefined)?.trim() || "New message",
      body: body.length > 140 ? body.slice(0, 137) + "…" : body,
      tag: `dm-${t.id}`,
      url: `/chat/dm?t=${t.id}`,
    },
  ]);
  return NextResponse.json({ sent });
}
