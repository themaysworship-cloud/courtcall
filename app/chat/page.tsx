"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cached, remember } from "@/lib/cache";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import { Avatar } from "@/components/Avatar";
import { ChatSwitch } from "@/components/ChatSwitch";
import type { Message, Pin, Reaction } from "@/lib/types";
import { pinPreview, pinsForRoom } from "@/lib/pins";
import { reportChatMessage } from "@/lib/push";
import { canSeeRoom, chatHref, dayRoom, roomTitle, type RoomRef } from "@/lib/rooms";
import { shrinkImage } from "@/lib/image";
import { COURT_TIME_LABEL } from "@/lib/config";
import { dayLabel, fromISODate, messageTime, toISODate } from "@/lib/dates";

const GROUP_GAP_MS = 5 * 60 * 1000;
const EMOJIS = ["👍", "❤️", "😂", "🔥", "🙌", "😮"];
const LONG_PRESS_MS = 420;

export default function ChatPage() {
  return (
    <Suspense>
      <Chat />
    </Suspense>
  );
}

function Chat() {
  const params = useSearchParams();
  const room = params.get("room") || "general";
  const { auth, members, group, squads, mySquadIds, isAdmin } = useAuth();
  // Before migration 005 runs there are no squads, so every room is club-wide.
  const squadId = squads.length ? params.get("squad") || null : null;
  const here: RoomRef = { room, squadId };
  const myId = auth!.user.id;
  const gid = group?.id ?? "";
  const ck = `chat:${gid}:${room}:${squadId ?? "club"}`;
  const [messages, setMessagesState] = useState<Message[]>(() => cached<Message[]>(ck) ?? []);
  const setMessages = (next: Message[] | ((prev: Message[]) => Message[])) =>
    setMessagesState((prev) => {
      const value = typeof next === "function" ? next(prev) : next;
      remember(ck, value.filter((m) => m.id > 0));
      return value;
    });
  // Day chats for the days ahead I'm in for.
  const [upcoming, setUpcoming] = useState<{ date: string; ref: RoomRef }[]>(
    () => cached<{ date: string; ref: RoomRef }[]>(`chat:upcoming:${gid}`) ?? [],
  );
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [menuFor, setMenuFor] = useState<Message | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  // Admin pins for this room, newest first. They stay until an admin unpins them.
  const [pins, setPinsState] = useState<Pin[]>(() => cached<Pin[]>(`pins:${ck}`) ?? []);
  const setPins = (next: (prev: Pin[]) => Pin[]) =>
    setPinsState((prev) => remember(`pins:${ck}`, pinsForRoom(next(prev), here)));
  // Pinned messages older than the loaded 200 are fetched on their own.
  const [pinnedExtra, setPinnedExtra] = useState<Record<number, Message>>({});
  const [showPins, setShowPins] = useState(false);
  const [flash, setFlash] = useState<number | null>(null);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!gid) return;
    let alive = true;
    setMessagesState(cached<Message[]>(ck) ?? []);
    const q = supabase.from("messages").select("*").eq("group_id", gid).eq("room", room);
    // Club rooms have no squad. Before migration 005 there is no squad column, so skip the filter.
    (squadId ? q.eq("squad_id", squadId) : squads.length ? q.is("squad_id", null) : q)
      .order("created_at", { ascending: false })
      .limit(200)
      .then(async ({ data }) => {
        if (!alive || !data) return;
        const list = (data as Message[]).reverse();
        setMessages(list);
        if (list.length) {
          const { data: r } = await supabase
            .from("message_reactions")
            .select("message_id, user_id, emoji")
            .in(
              "message_id",
              list.map((m) => m.id),
            );
          if (alive) setReactions((r ?? []) as Reaction[]);
        } else setReactions([]);
      });

    setPinsState(cached<Pin[]>(`pins:${ck}`) ?? []);
    setPinnedExtra({});
    setShowPins(false);
    const pq = supabase.from("message_pins").select("*").eq("group_id", gid).eq("room", room);
    // Before migration 006 runs there is no pins table; the error just means no pins.
    (squadId ? pq.eq("squad_id", squadId) : pq.is("squad_id", null)).then(({ data }) => {
      if (!alive) return;
      const list = (data ?? []) as Pin[];
      setPins(() => list);
      loadPinned(list.map((x) => x.message_id), () => alive);
    });

    const ch = supabase
      .channel(`room-${gid}-${room}-${squadId ?? "club"}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `room=eq.${room}` },
        (p) => {
          const m = p.new as Message;
          if (m.group_id && m.group_id !== gid) return;
          if ((m.squad_id ?? null) !== squadId) return;
          setMessages((prev) => {
            if (prev.some((x) => x.id === m.id)) return prev;
            // Replace my own "sending" copy if this is the saved version of it.
            const temp = prev.findIndex((x) => x.id < 0 && x.user_id === m.user_id && x.body === m.body);
            if (temp >= 0) return [...prev.slice(0, temp), m, ...prev.slice(temp + 1)];
            return [...prev, m];
          });
        },
      )
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, (p) => {
        const id = (p.old as Partial<Message>).id;
        setMessages((prev) => prev.filter((x) => x.id !== id));
        setPins((prev) => prev.filter((x) => x.message_id !== id));
      })
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "message_pins", filter: `room=eq.${room}` },
        (p) => {
          const pin = p.new as Pin;
          if (pin.group_id !== gid || (pin.squad_id ?? null) !== squadId) return;
          setPins((prev) => [...prev.filter((x) => x.message_id !== pin.message_id), pin]);
          loadPinned([pin.message_id], () => alive);
        },
      )
      // Unpins: a delete only carries the message id, so drop it by id.
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "message_pins" }, (p) => {
        const id = (p.old as Partial<Pin>).message_id;
        setPins((prev) => prev.filter((x) => x.message_id !== id));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "message_reactions" }, (p) => {
        const r = (p.eventType === "DELETE" ? p.old : p.new) as Reaction;
        setReactions((prev) => {
          const rest = prev.filter((x) => !(x.message_id === r.message_id && x.user_id === r.user_id && x.emoji === r.emoji));
          return p.eventType === "DELETE" ? rest : [...rest, r];
        });
      })
      .subscribe();

    if (room === "general" || room === "squad") {
      const today = toISODate(new Date());
      Promise.all([
        supabase
          .from("day_rsvps")
          .select("play_date, squad_id")
          .eq("group_id", gid)
          .eq("user_id", myId)
          .eq("status", "in")
          .gte("play_date", today)
          .order("play_date")
          .limit(6),
        supabase.from("combined_days").select("play_date").eq("group_id", gid).gte("play_date", today),
      ]).then(([{ data }, combined]) => {
        if (!alive) return;
        const both = new Set((combined.data ?? []).map((r) => r.play_date as string));
        const list = (data ?? []).map((r) => ({
          date: r.play_date as string,
          ref: dayRoom(r.play_date as string, (r.squad_id as string | null) ?? null, both.has(r.play_date as string)),
        }));
        setUpcoming(remember(`chat:upcoming:${gid}`, list));
      });
    }

    return () => {
      alive = false;
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, squadId, myId, gid, squads.length]);

  useLayoutEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  async function send(e?: React.FormEvent, photo?: File) {
    e?.preventDefault();
    const body = text.trim();
    if (!body && !photo) return;
    setError(null);
    setText("");
    inputRef.current?.focus();
    // Show it right away; swap in the saved copy when the server answers.
    const tempId = -Date.now();
    const preview = photo ? URL.createObjectURL(photo) : null;
    const temp: Message = {
      id: tempId,
      group_id: gid,
      squad_id: squadId,
      room,
      user_id: myId,
      body,
      image_url: preview,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, temp]);
    let image_url: string | null = null;
    if (photo) {
      const blob = await shrinkImage(photo, 1280).catch(() => photo);
      const path = `${myId}/${Date.now()}.jpg`;
      const up = await supabase.storage
        .from("chat")
        .upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000" });
      if (up.error) {
        setError(up.error.message);
        setMessages((prev) => prev.filter((x) => x.id !== tempId));
        return;
      }
      image_url = supabase.storage.from("chat").getPublicUrl(path).data.publicUrl;
    }
    const { data, error } = await supabase
      .from("messages")
      .insert({
        group_id: gid,
        room,
        user_id: myId,
        body,
        ...(squads.length ? { squad_id: squadId } : {}),
        ...(image_url ? { image_url } : {}),
      })
      .select()
      .single();
    if (error) {
      setError(error.message);
      setText(body);
      setMessages((prev) => prev.filter((x) => x.id !== tempId));
    } else {
      reportChatMessage(data.id);
      setMessages((prev) => {
        const without = prev.filter((x) => x.id !== tempId);
        return without.some((x) => x.id === data.id) ? without : [...without, data as Message];
      });
    }
  }

  async function toggleReaction(m: Message, emoji: string) {
    setMenuFor(null);
    if (m.id < 0) return;
    navigator.vibrate?.(8);
    const has = reactions.some((r) => r.message_id === m.id && r.user_id === myId && r.emoji === emoji);
    const row = { message_id: m.id, user_id: myId, emoji };
    setReactions((prev) =>
      has
        ? prev.filter((r) => !(r.message_id === m.id && r.user_id === myId && r.emoji === emoji))
        : [...prev, row],
    );
    const { error } = has
      ? await supabase.from("message_reactions").delete().match(row)
      : await supabase.from("message_reactions").insert(row);
    if (error) setError(error.message);
  }

  /** Fetch pinned messages that aren't among the loaded ones. */
  async function loadPinned(ids: number[], alive: () => boolean) {
    if (!ids.length) return;
    const { data } = await supabase.from("messages").select("*").in("id", ids);
    if (!alive() || !data) return;
    setPinnedExtra((prev) => {
      const next = { ...prev };
      (data as Message[]).forEach((m) => (next[m.id] = m));
      return next;
    });
  }

  async function togglePin(m: Message) {
    setMenuFor(null);
    if (m.id < 0 || !isAdmin) return;
    const pinned = pins.some((x) => x.message_id === m.id);
    setError(null);
    const { error } = await supabase.rpc(pinned ? "unpin_message" : "pin_message", { mid: m.id });
    if (error) {
      setError(error.message);
      return;
    }
    navigator.vibrate?.(8);
    setPins((prev) =>
      pinned
        ? prev.filter((x) => x.message_id !== m.id)
        : [
            ...prev.filter((x) => x.message_id !== m.id),
            {
              message_id: m.id,
              group_id: gid,
              squad_id: squadId,
              room,
              pinned_by: myId,
              pinned_at: new Date().toISOString(),
            },
          ],
    );
    if (!pinned) setPinnedExtra((prev) => ({ ...prev, [m.id]: m }));
  }

  /** Scroll to a pinned message and highlight it. If it's too old to be loaded, show the pinned list instead. */
  function jumpTo(id: number) {
    const el = document.getElementById(`msg-${id}`);
    if (!el) {
      setShowPins(true);
      return;
    }
    setShowPins(false);
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    setFlash(id);
    setTimeout(() => setFlash((f) => (f === id ? null : f)), 1600);
  }

  function pressStart(m: Message) {
    pressTimer.current = setTimeout(() => {
      navigator.vibrate?.(10);
      setMenuFor(m);
    }, LONG_PRESS_MS);
  }
  function pressEnd() {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  }

  async function del(m: Message) {
    setMenuFor(null);
    if (!confirm("Delete this message?")) return;
    await supabase.from("messages").delete().eq("id", m.id);
    setMessages((prev) => prev.filter((x) => x.id !== m.id));
  }

  const dayDate = room.startsWith("day-") ? room.slice(4) : null;
  const clubName = group?.name ?? "Club chat";
  const title = dayDate ? dayLabel(fromISODate(dayDate)) : roomTitle(here, squads, clubName);
  const allowed = canSeeRoom(squads, mySquadIds, here);
  const byId = new Map<number, Message>();
  Object.values(pinnedExtra).forEach((m) => byId.set(m.id, m));
  messages.forEach((m) => m.id > 0 && byId.set(m.id, m));
  const pinnedIds = new Set(pins.map((x) => x.message_id));
  const topPin = pins[0];
  // Club chat, then each of my squads' chats.
  const tabs: RoomRef[] = [
    { room: "general", squadId: null },
    ...squads.filter((s) => mySquadIds.includes(s.id)).map((s) => ({ room: "squad", squadId: s.id })),
  ];

  return (
    <main className="chat">
      <header className="chat-head">
        {dayDate && (
          <Link href="/week" className="icon-btn" aria-label="Back to courts">
            ‹
          </Link>
        )}
        <div>
          <h1>{title}</h1>
          {dayDate && (
            <span className="muted small">
              {COURT_TIME_LABEL} court chat
              {squads.length > 0 && ` · ${squadId ? roomTitle(here, squads, clubName) : "both squads"}`}
            </span>
          )}
          {!dayDate && <span className="muted small block">{room === "general" ? "Everyone in the club" : "Just your squad"}</span>}
        </div>
      </header>

      {!dayDate && <ChatSwitch active="groups" />}
      {!dayDate && tabs.length > 1 && (
        <nav className="room-tabs" aria-label="Chats">
          {tabs.map((t) => {
            const on = t.room === room && t.squadId === squadId;
            return (
              <Link key={chatHref(t)} href={chatHref(t)} className={`chip ${on ? "on" : ""}`} replace>
                {t.room === "general" ? clubName : roomTitle(t, squads, clubName)}
              </Link>
            );
          })}
        </nav>
      )}

      {!dayDate && upcoming.length > 0 && (
        <div className="chips">
          {upcoming.map((u) => (
            <Link key={u.date} href={chatHref(u.ref)} className="chip">
              {fromISODate(u.date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
            </Link>
          ))}
        </div>
      )}
      {!allowed && <p className="muted center-text">This chat is for another squad.</p>}

      {topPin && (
        <div className="pinned-bar">
          <button className="pinned-main" onClick={() => jumpTo(topPin.message_id)}>
            <span className="pinned-icon" aria-hidden>
              📌
            </span>
            <span className="pinned-text">
              <span className="pinned-label">
                Pinned{byId.get(topPin.message_id) ? ` · ${members[byId.get(topPin.message_id)!.user_id]?.full_name || "Member"}` : ""}
              </span>
              <span className="pinned-preview">{pinPreview(byId.get(topPin.message_id))}</span>
            </span>
          </button>
          <button className="pinned-all" onClick={() => setShowPins(true)}>
            {pins.length > 1 ? `All ${pins.length}` : "View"}
          </button>
        </div>
      )}

      <div className="messages">
        {messages.length === 0 && <p className="muted center-text">No messages yet. Say hi 👋</p>}
        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const next = messages[i + 1];
          const mine = m.user_id === myId;
          const startsGroup =
            !prev ||
            prev.user_id !== m.user_id ||
            new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() > GROUP_GAP_MS;
          const endsGroup =
            !next ||
            next.user_id !== m.user_id ||
            new Date(next.created_at).getTime() - new Date(m.created_at).getTime() > GROUP_GAP_MS;
          const showDay = !prev || toISODate(new Date(prev.created_at)) !== toISODate(new Date(m.created_at));
          const author = members[m.user_id];
          return (
            <div key={m.id} id={m.id > 0 ? `msg-${m.id}` : undefined}>
              {showDay && <div className="day-divider">{dayLabel(new Date(m.created_at))}</div>}
              <div
                className={`msg ${mine ? "mine" : ""} ${startsGroup ? "first" : ""} ${endsGroup ? "last" : ""} ${m.id < 0 ? "sending" : ""} ${flash === m.id ? "flash" : ""}`}
              >
                {!mine && (
                  <div className="msg-avatar">
                    {endsGroup && (
                      <Link href={`/members?u=${m.user_id}`}>
                        <Avatar profile={author} size={30} />
                      </Link>
                    )}
                  </div>
                )}
                <div className="msg-col">
                  {startsGroup && !mine && <div className="msg-name">{author?.full_name || "Member"}</div>}
                  {pinnedIds.has(m.id) && <div className="msg-pinned">📌 Pinned</div>}
                  <div
                    className={`bubble ${m.image_url ? "has-img" : ""}`}
                    title={messageTime(m.created_at)}
                    onPointerDown={() => pressStart(m)}
                    onPointerUp={pressEnd}
                    onPointerLeave={pressEnd}
                    onPointerCancel={pressEnd}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      pressEnd();
                      setMenuFor(m);
                    }}
                    onDoubleClick={() => toggleReaction(m, "👍")}
                  >
                    {m.image_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        className="chat-img"
                        src={m.image_url}
                        alt="Photo"
                        loading="lazy"
                        onClick={() => m.image_url && setViewing(m.image_url)}
                      />
                    )}
                    {m.body && <span className="bubble-text">{m.body}</span>}
                  </div>
                  <ReactionPills
                    list={reactions.filter((r) => r.message_id === m.id)}
                    myId={myId}
                    onToggle={(e) => toggleReaction(m, e)}
                  />
                  {endsGroup && <div className="msg-time">{messageTime(m.created_at)}</div>}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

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
          placeholder="Message"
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
      {menuFor && (
        <div className="sheet-backdrop" onClick={() => setMenuFor(null)}>
          <div className="sheet msg-menu" onClick={(e) => e.stopPropagation()}>
            <div className="emoji-row">
              {EMOJIS.map((e) => {
                const on = reactions.some((r) => r.message_id === menuFor.id && r.user_id === myId && r.emoji === e);
                return (
                  <button key={e} className={on ? "on" : ""} onClick={() => toggleReaction(menuFor, e)}>
                    {e}
                  </button>
                );
              })}
            </div>
            {menuFor.body && (
              <button
                className="menu-item"
                onClick={() => {
                  navigator.clipboard?.writeText(menuFor.body).catch(() => {});
                  setMenuFor(null);
                }}
              >
                Copy text
              </button>
            )}
            {isAdmin && menuFor.id > 0 && (
              <button className="menu-item" onClick={() => togglePin(menuFor)}>
                {pinnedIds.has(menuFor.id) ? "Unpin" : "Pin to top"}
              </button>
            )}
            {menuFor.user_id === myId && menuFor.id > 0 && (
              <button className="menu-item danger" onClick={() => del(menuFor)}>
                Delete message
              </button>
            )}
            <button className="menu-item" onClick={() => setMenuFor(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {showPins && (
        <div className="sheet-backdrop" onClick={() => setShowPins(false)}>
          <div className="sheet pins-sheet" onClick={(e) => e.stopPropagation()}>
            <h2>Pinned · {pins.length}</h2>
            {pins.length === 0 && <p className="muted">Nothing is pinned.</p>}
            <ul className="pins-list">
              {pins.map((pin) => {
                const m = byId.get(pin.message_id);
                return (
                  <li key={pin.message_id}>
                    <button className="pin-row" onClick={() => jumpTo(pin.message_id)}>
                      <span className="pinned-label">
                        {m ? members[m.user_id]?.full_name || "Member" : "Member"}
                        {m && ` · ${messageTime(m.created_at)}`}
                      </span>
                      <span className="pin-body">
                        {m?.image_url && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img className="pin-thumb" src={m.image_url} alt="Photo" />
                        )}
                        {m ? m.body || (m.image_url ? "" : "Pinned message") : "Pinned message"}
                      </span>
                    </button>
                    {isAdmin && (
                      <button className="link-btn" onClick={() => m && togglePin(m)} disabled={!m}>
                        Unpin
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            <button className="btn" onClick={() => setShowPins(false)}>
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

function ReactionPills({
  list,
  myId,
  onToggle,
}: {
  list: Reaction[];
  myId: string;
  onToggle: (emoji: string) => void;
}) {
  if (!list.length) return null;
  const counts = new Map<string, { n: number; mine: boolean }>();
  list.forEach((r) => {
    const c = counts.get(r.emoji) ?? { n: 0, mine: false };
    counts.set(r.emoji, { n: c.n + 1, mine: c.mine || r.user_id === myId });
  });
  return (
    <div className="reactions">
      {[...counts.entries()].map(([emoji, c]) => (
        <button key={emoji} className={`reaction ${c.mine ? "mine" : ""}`} onClick={() => onToggle(emoji)}>
          {emoji}
          {c.n > 1 && <span>{c.n}</span>}
        </button>
      ))}
    </div>
  );
}
