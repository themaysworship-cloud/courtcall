"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Avatar } from "@/components/Avatar";
import { ChatSwitch } from "@/components/ChatSwitch";
import { dmPreview, inboxTime } from "@/lib/dm";
import { openDm } from "@/lib/openDm";

export default function MessagesPage() {
  const { auth, members, dmThreads } = useAuth();
  const myId = auth!.user.id;
  const [picking, setPicking] = useState(false);
  return (
    <main className="chat inbox">
      <header className="chat-head inbox-head">
        <div>
          <h1>Chat</h1>
        </div>
        <button className="new-msg" onClick={() => setPicking(true)} aria-label="New message">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
          </svg>
          New message
        </button>
      </header>
      <ChatSwitch active="messages" />

      <div className="inbox-list">
        {dmThreads.length === 0 && (
          <div className="inbox-empty">
            <div className="inbox-empty-icon" aria-hidden>
              💬
            </div>
            <h2>No messages yet</h2>
            <p className="muted">Message anyone in the club privately. Only the two of you can see it.</p>
            <button className="btn primary" onClick={() => setPicking(true)}>
              New message
            </button>
          </div>
        )}
        <ul>
          {dmThreads.map((t) => {
            const p = members[t.other_id];
            return (
              <li key={t.thread_id}>
                <Link href={`/chat/dm?t=${t.thread_id}`} className={`thread ${t.unread ? "unread" : ""}`}>
                  <Avatar profile={p} size={52} />
                  <div className="thread-main">
                    <div className="thread-top">
                      <strong className="thread-name">{p?.full_name || "Former member"}</strong>
                      <span className="thread-time">{inboxTime(t.last_at)}</span>
                    </div>
                    <div className="thread-bottom">
                      <span className="thread-last">{dmPreview(t, myId)}</span>
                      {t.muted && (
                        <span className="thread-muted" aria-label="Muted">
                          🔕
                        </span>
                      )}
                      {t.unread && <span className="unread-dot" aria-label="Unread" />}
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
      {picking && <PeoplePicker onClose={() => setPicking(false)} />}
    </main>
  );
}

/** New message: pick someone in the club. */
function PeoplePicker({ onClose }: { onClose: () => void }) {
  const { auth, members } = useAuth();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const people = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return Object.values(members)
      .filter((p) => p.id !== auth?.user.id && (!needle || (p.full_name || "").toLowerCase().includes(needle)))
      .sort((a, b) => (a.full_name || "").localeCompare(b.full_name || ""));
  }, [members, q, auth]);
  async function pick(id: string) {
    setBusy(id);
    setError(null);
    const r = await openDm(id);
    if ("error" in r) {
      setError(r.error);
      setBusy(null);
    } else router.push(`/chat/dm?t=${r.threadId}`);
  }
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet picker" onClick={(e) => e.stopPropagation()}>
        <div className="picker-head">
          <h2>New message</h2>
          <button className="link-btn" onClick={onClose}>
            Cancel
          </button>
        </div>
        <input className="search" autoFocus placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
        {error && <p className="error">{error}</p>}
        <ul className="picker-list">
          {people.map((p) => (
            <li key={p.id}>
              <button disabled={busy !== null} onClick={() => pick(p.id)}>
                <Avatar profile={p} size={40} />
                <span className="picker-name">{p.full_name || "Member"}</span>
                {p.skill_level && <span className="muted small">{p.skill_level}</span>}
                {busy === p.id && <span className="muted small">Opening…</span>}
              </button>
            </li>
          ))}
          {people.length === 0 && <li className="muted small empty-row">Nobody matches that name.</li>}
        </ul>
      </div>
    </div>
  );
}
