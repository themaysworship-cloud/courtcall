"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/lib/supabase";
import { cached, remember } from "@/lib/cache";
import { parseAbout, splitLinks } from "@/lib/about";
import type { AboutRow } from "@/lib/types";

const MAX_LEN = 10000;

export default function AboutPage() {
  const { group, isAdmin, members } = useAuth();
  const gid = group?.id ?? "";
  const ck = `about:${gid}`;
  const [about, setAbout] = useState<AboutRow | null>(() => cached<AboutRow>(ck) ?? null);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!gid) return;
    let alive = true;
    setAbout(cached<AboutRow>(ck) ?? null);
    supabase
      .from("club_about")
      .select("*")
      .eq("group_id", gid)
      .maybeSingle()
      .then(({ data }) => {
        if (!alive) return;
        // Before the database update runs there's no About table; that just means nothing to show yet.
        setAbout(data ? remember(ck, data as AboutRow) : null);
        setLoaded(true);
      });
    const ch = supabase
      .channel(`about-${gid}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "club_about", filter: `group_id=eq.${gid}` }, (p) => {
        if (p.eventType === "DELETE") setAbout(null);
        else setAbout(remember(ck, p.new as AboutRow));
      })
      .subscribe();
    return () => {
      alive = false;
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gid]);

  async function save() {
    const body = draft.trim();
    if (!body) return setError("About can't be empty.");
    setSaving(true);
    setError(null);
    const { error } = await supabase.rpc("set_club_about", { g: gid, new_body: body });
    setSaving(false);
    if (error) return setError(error.message);
    setAbout(remember(ck, { group_id: gid, body, updated_by: null, updated_at: new Date().toISOString() }));
    setEditing(false);
  }

  const editor = about?.updated_by ? members[about.updated_by]?.full_name : null;

  return (
    <main className="page about">
      <header className="about-head">
        <div>
          <h1>About</h1>
          <span className="muted small">{group?.name ?? "Club"}</span>
        </div>
        {isAdmin && !editing && (
          <button
            className="btn ghost"
            onClick={() => {
              setDraft(about?.body ?? "");
              setError(null);
              setEditing(true);
            }}
          >
            Edit
          </button>
        )}
      </header>

      {editing ? (
        <div className="card about-edit">
          <textarea
            value={draft}
            maxLength={MAX_LEN}
            onChange={(e) => setDraft(e.target.value)}
            rows={18}
            aria-label="About text"
            autoFocus
          />
          <p className="muted small">
            Start a line with <code>## </code> for a heading or <code>- </code> for a list item. Leave a blank line between
            sections. Links starting with https:// can be tapped.
          </p>
          {error && <p className="error">{error}</p>}
          <div className="about-actions">
            <button className="btn ghost" onClick={() => setEditing(false)} disabled={saving}>
              Cancel
            </button>
            <button className="btn primary" onClick={save} disabled={saving || !draft.trim()}>
              {saving ? "Saving…" : "Save for everyone"}
            </button>
          </div>
        </div>
      ) : about ? (
        <article className="card about-body">
          {parseAbout(about.body).map((b, i) =>
            b.kind === "heading" ? (
              <h2 key={i}>{b.text}</h2>
            ) : b.kind === "list" ? (
              <ul key={i}>
                {b.items.map((t, j) => (
                  <li key={j}>
                    <Linked text={t} />
                  </li>
                ))}
              </ul>
            ) : (
              <p key={i}>
                <Linked text={b.text} />
              </p>
            ),
          )}
          {editor && <p className="muted small about-meta">Last edited by {editor}</p>}
        </article>
      ) : (
        loaded && (
          <p className="muted center-text">
            {isAdmin ? "Nothing here yet. Tap Edit to write the club's About page." : "Nothing here yet."}
          </p>
        )
      )}
    </main>
  );
}

function Linked({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((part, i) =>
        part.href ? (
          <a key={i} href={part.href} target="_blank" rel="noopener noreferrer">
            {part.text}
          </a>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}
