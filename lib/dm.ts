/** One row of the Messages list (public.my_dm_threads in migration 007). */
export type DmThread = {
  thread_id: string;
  other_id: string;
  last_body: string;
  last_has_photo: boolean;
  last_sender: string;
  last_at: string;
  unread: boolean;
  muted: boolean;
  blocked: boolean;
  can_reply: boolean;
  other_read_at: string;
};

export type DmMessage = {
  id: number;
  thread_id: string;
  sender: string;
  body: string;
  image_path: string | null;
  created_at: string;
};

/** How many conversations have something I haven't read. */
export function unreadCount(threads: Pick<DmThread, "unread">[]): number {
  return threads.filter((t) => t.unread).length;
}

/** The last line, as the Messages list shows it. */
export function dmPreview(t: Pick<DmThread, "last_body" | "last_has_photo" | "last_sender">, myId: string): string {
  const text = (t.last_body ?? "").trim();
  const body = t.last_has_photo ? (text ? `📷 ${text}` : "📷 Photo") : text;
  return t.last_sender === myId ? `You: ${body}` : body;
}

/** The message that gets "Seen" under it: my last message, if it's the newest one and they've read it. */
export function lastSeenId(
  msgs: Pick<DmMessage, "id" | "sender" | "created_at">[],
  myId: string,
  otherReadAt: string | null | undefined,
): number | null {
  const last = msgs[msgs.length - 1];
  if (!last || last.sender !== myId || last.id < 0 || !otherReadAt) return null;
  return new Date(otherReadAt).getTime() >= new Date(last.created_at).getTime() ? last.id : null;
}

/** One alert per conversation until the person reads it: the key changes only when they read. */
export function dmAlertKey(threadId: string, recipient: string, recipientLastRead: string): string {
  return `dm:${threadId}:${recipient}:${recipientLastRead}`;
}

function dayKey(d: Date, tz: string) {
  return d.toLocaleDateString("en-CA", { timeZone: tz });
}

/** Today: the time. Yesterday. This week: the weekday. Older: the date. */
export function inboxTime(iso: string, now = new Date(), tz?: string): string {
  const zone = tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const d = new Date(iso);
  if (dayKey(d, zone) === dayKey(now, zone)) {
    return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone });
  }
  const y = new Date(now.getTime() - 24 * 3600 * 1000);
  if (dayKey(d, zone) === dayKey(y, zone)) return "Yesterday";
  if (now.getTime() - d.getTime() < 6 * 24 * 3600 * 1000) {
    return d.toLocaleDateString("en-US", { weekday: "short", timeZone: zone });
  }
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: zone });
}
