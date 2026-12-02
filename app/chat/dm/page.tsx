"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import { Avatar } from "@/components/Avatar";
import { lastSeenId, type DmMessage } from "@/lib/dm";
import { reportDm } from "@/lib/push";
import { shrinkImage } from "@/lib/image";
import { dayLabel, messageTime, toISODate } from "@/lib/dates";
import { cached, remember } from "@/lib/cache";

const GROUP_GAP_MS = 5 * 60 * 1000;

export default function DmPage() {
  return (
    <Suspense>
      <Conversation />
    </Suspense>
  );
}

type Thread = { id: string; user_a: string; user_b: string };

function Conversation() {
  const params = useSearchParams();
  const router = useRouter();
  const threadId = params.get("t") ?? "";
  const { auth, members, dmThreads, refreshDms } = useAuth();
  const myId = auth!.user.id;
  const ck = `dm:${threadId}`;
  const [thread, setThread] = useState<Thread | null>(null);
  const [missing, setMissing] = useState(false);
  const [msgs, setMsgs] = useState<DmMessage[]>(() => cached<DmMessage[]>(ck) ?? []);
  const [otherReadAt, setOtherReadAt] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const otherId = thread ? (thread.user_a === myId ? thread.user_b : thread.user_a) : null;
  const other = otherId ? members[otherId] : null;
  const info = dmThreads.find((t) => t.thread_id === threadId);
  const muted = info?.muted ?? false;
  const blocked = info?.blocked ?? false;
  const canReply = info ? info.can_reply : true;

  const load = useCallback(async () => {
    if (!threadId) return;
    const [{ data: t }, { data: rows }] = await Promise.all([
      supabase.from("dm_threads").select("id, user_a, user_b").eq("id", threadId).maybeSingle(),
      supabase
        .from("dm_messages")
        .select("*")
        .eq("thread_id", threadId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(300),
    ]);
    if (!t) {
      setMissing(true);
      return;
    }
    setThread(t as Thread);
    const list = ((rows ?? []) as DmMessage[]).reverse();
    setMsgs(remember(ck, list));
    const other = (t.user_a === myId ? t.user_b : t.user_a) as string;
    const { data: read } = await supabase
      .from("dm_reads")
      .select("last_read_at")
      .eq("thread_id", threadId)
      .eq("user_id", other)
      .maybeSingle();
    setOtherReadAt((read?.last_read_at as string | undefined) ?? null);
  }, [threadId, myId, ck]);

  const markRead = useCallback(async () => {
    if (!threadId || document.visibilityState !== "visible") return;
    await supabase.rpc("mark_dm_read", { t: threadId });
    refreshDms();
  }, [threadId, refreshDms]);

  useEffect(() => {
    load().then(markRead);
    const ch = supabase
      .channel(`dm-${threadId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "dm_messages", filter: `thread_id=eq.${threadId}` }, (p) => {
        const m = p.new as DmMessage;
        setMsgs((prev) => (prev.some((x) => x.id === m.id) ? prev : remember(ck, [...prev.filter((x) => !(x.id < 0 && x.sender === m.sender && x.body === m.body)), m])));
        if (m.sender !== myId) markRead();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "dm_reads", filter: `thread_id=eq.${threadId}` }, (p) => {
        const r = p.new as { user_id: string; last_read_at: string };
        if (r?.user_id && r.user_id !== myId) setOtherReadAt(r.last_read_at);
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") load();
      });
    const onShow = () => {
      if (document.visibilityState === "visible") load().then(markRead);
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      supabase.removeChannel(ch);
    };
  }, [threadId, myId, ck, load, markRead]);

  // Private photos: short-lived links that only the two people can get.
  useEffect(() => {
    const need = msgs.filter((m) => m.image_path && !photoUrls[m.image_path]).map((m) => m.image_path!);
    if (!need.length) return;
    supabase.storage
      .from("dm")
      .createSignedUrls(need, 60 * 60)
      .then(({ data }) => {
        if (!data) return;
        setPhotoUrls((prev) => {
          const next = { ...prev };
          data.forEach((d) => d.path && d.signedUrl && (next[d.path] = d.signedUrl));
          return next;
        });
      });
  }, [msgs, photoUrls]);

  useLayoutEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs.length]);

  async function send(e?: React.FormEvent, photo?: File) {
    e?.preventDefault();
    const body = text.trim();
    if ((!body && !photo) || !thread) return;
    setError(null);
    let image_path: string | null = null;
    if (photo) {
      const blob = await shrinkImage(photo, 1280).catch(() => photo);
      image_path = `${thread.id}/${myId}/${Date.now()}.jpg`;
      const up = await supabase.storage.from("dm").upload(image_path, blob, { contentType: "image/jpeg" });
      if (up.error) {
        setError(up.error.message);
        return;
      }
    }
    const temp: DmMessage = {
      id: -Date.now(),
      thread_id: thread.id,
      sender: myId,
      body: photo ? "" : body,
      image_path,
      created_at: new Date().toISOString(),
    };
    setMsgs((prev) => [...prev, temp]);
    if (!photo) setText("");
    const { data, error } = await supabase
      .from("dm_messages")
      .insert({ thread_id: thread.id, sender: myId, body: temp.body, image_path })
      .select()
      .single();
    if (error) {
      setMsgs((prev) => prev.filter((m) => m.id !== temp.id));
      if (!photo) setText(body);
      setError(canReply ? error.message : "You can't message this person right now.");
      return;
    }
    const saved = data as DmMessage;
    setMsgs((prev) => remember(ck, [...prev.filter((m) => m.id !== temp.id && m.id !== saved.id), saved]));
    reportDm(saved.id);
    refreshDms();
    inputRef.current?.focus();
  }

  async function toggleMute() {
    setMenu(false);
    await supabase.rpc("set_dm_muted", { t: threadId, muted: !muted });
    refreshDms();
  }
  async function toggleBlock() {
    if (!otherId) return;
    const name = other?.full_name?.split(" ")[0] || "this person";
    if (!blocked && !confirm(`Block ${name}? Neither of you can message the other until you unblock. They aren't told.`)) return;
    setMenu(false);
    await supabase.rpc("set_block", { target: otherId, blocked: !blocked });
    refreshDms();
  }

  if (missing) {
    return (
      <main className="page center">
        <p className="muted">This conversation isn&apos;t available.</p>
        <Link className="btn ghost" href="/chat/messages">
          Back to Messages
        </Link>
      </main>
    );
  }

  const seenId = lastSeenId(msgs, myId, otherReadAt);
  const firstName = other?.full_name?.split(" ")[0] || "them";

  return (
    <main className="chat dm">
      <header className="chat-head dm-head">
        <button className="icon-btn" aria-label="Back to Messages" onClick={() => router.push("/chat/messages")}>
          ‹
        </button>
        <Link href={otherId ? `/members?u=${otherId}` : "#"} className="dm-who">
          <Avatar profile={other} size={38} />
          <div>
            <h1>{other?.full_name || "Former member"}</h1>
            <span className="muted small">{muted ? "Muted · " : ""}Private conversation</span>
          </div>
        </Link>
        <button className="icon-btn dm-more" aria-label="Conversation options" onClick={() => setMenu(true)}>
          ⋯
        </button>
      </header>

      <div className="messages">
        {msgs.length === 0 && (
          <div className="dm-start">
            <Avatar profile={other} size={72} />
            <strong>{other?.full_name}</strong>
            <p className="muted small">Only you and {firstName} can see this conversation.</p>
          </div>
        )}
        {msgs.map((m, i) => {
          const prev = msgs[i - 1];
          const next = msgs[i + 1];
          const mine = m.sender === myId;
          const startsGroup =
            !prev || prev.sender !== m.sender || new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() > GROUP_GAP_MS;
          const endsGroup =
            !next || next.sender !== m.sender || new Date(next.created_at).getTime() - new Date(m.created_at).getTime() > GROUP_GAP_MS;
          const showDay = !prev || toISODate(new Date(prev.created_at)) !== toISODate(new Date(m.created_at));
          const url = m.image_path ? photoUrls[m.image_path] : null;
          return (
            <div key={m.id}>
              {showDay && <div className="day-divider">{dayLabel(new Date(m.created_at))}</div>}
              <div className={`msg ${mine ? "mine" : ""} ${startsGroup ? "first" : ""} ${endsGroup ? "last" : ""} ${m.id < 0 ? "sending" : ""}`}>
                <div className="msg-col">
                  <div className={`bubble ${m.image_path ? "has-img" : ""}`} title={messageTime(m.created_at)}>
                    {m.image_path &&
                      (url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className="chat-img" src={url} alt="Photo" loading="lazy" onClick={() => setViewing(url)} />
                      ) : (
                        <div className="chat-img placeholder" />
                      ))}
                    {m.body && <span>{m.body}</span>}
                  </div>
                  {endsGroup && <div className="msg-time">{messageTime(m.created_at)}</div>}
                  {seenId === m.id && <div className="seen">Seen</div>}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {canReply ? (
        <form className="composer" onSubmit={send}>
          {error && <p className="error">{error}</p>}
          <button type="button" className="photo-send" aria-label="Send a photo" onClick={() => fileRef.current?.click()}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="5" width="18" height="15" rx="3" />
              <circle cx="12" cy="12.5" r="3.5" />
              <path d="M8 5l1.5-2h5L16 5" />
            </svg>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) send(undefined, f);
            }}
          />
          <textarea
            ref={inputRef}
            rows={1}
            value={text}
            placeholder={`Message ${firstName}`}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button className="send" disabled={!text.trim()} aria-label="Send">
            ➤
          </button>
        </form>
      ) : (
        <div className="composer cant-reply">
          {blocked ? (
            <>
              <span className="muted small">You blocked {firstName}.</span>
              <button className="link-btn" onClick={toggleBlock}>
                Unblock
              </button>
            </>
          ) : (
            <span className="muted small">You can&apos;t reply to this conversation.</span>
          )}
        </div>
      )}

      {menu && (
        <div className="sheet-backdrop" onClick={() => setMenu(false)}>
          <div className="sheet msg-menu" onClick={(e) => e.stopPropagation()}>
            <button className="menu-item" onClick={toggleMute}>
              {muted ? "🔔 Unmute notifications" : "🔕 Mute notifications"}
            </button>
            <button className={`menu-item ${blocked ? "" : "danger"}`} onClick={toggleBlock}>
              {blocked ? `Unblock ${firstName}` : `🚫 Block ${firstName}`}
            </button>
            <button className="btn ghost full" onClick={() => setMenu(false)}>
              Close
            </button>
          </div>
        </div>
      )}

      {viewing && (
        <div className="viewer" onClick={() => setViewing(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={viewing} alt="Photo" />
        </div>
      )}
    </main>
  );
}
