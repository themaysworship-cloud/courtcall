// Runs the real schema, migrations 002 to 005, then 006 (admin pins) twice in PGlite,
// with small stand-ins for Supabase's auth, storage and realtime pieces.
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const SCHEMA = read("supabase/schema.sql");
const EARLIER = ["002_daily_opt_in.sql", "003_notifications.sql", "004_chat_extras.sql", "005_groups_ryvl.sql"].map((f) =>
  read(`supabase/migrations/${f}`),
);
const M006 = read("supabase/migrations/006_pins_and_about.sql");

const SUPABASE_STUBS = `
  create role authenticated;
  create role anon;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
  create publication supabase_realtime;
  grant usage on schema public, auth to authenticated;
  grant execute on function auth.uid() to authenticated;
  alter default privileges in schema public grant all on tables to authenticated;
  alter default privileges in schema public grant all on sequences to authenticated;
`;

const U = {
  colten: "00000000-0000-0000-0000-000000000001", // 3.5, app owner (admin)
  a30: "00000000-0000-0000-0000-000000000002", // 3.0 member
  b40: "00000000-0000-0000-0000-000000000003", // 4.0, made a club admin below
  c35: "00000000-0000-0000-0000-000000000004", // 3.5 member, both squads
  d40: "00000000-0000-0000-0000-000000000005", // 4.0 member
};

let db: PGlite;
let club: string;
let sq30: string;
let sq40: string;
const msg: Record<string, number> = {};

async function as(user: string | null) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user ?? ""]);
}
/** Run fn as a signed-in user, with row level security on, like the app does. */
async function signedIn<T>(user: string, fn: () => Promise<T>): Promise<T> {
  await as(user);
  await db.exec(`set role authenticated`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
  }
}
async function pinnedIds(user: string, room: string, squad: string | null): Promise<number[]> {
  return signedIn(user, async () => {
    const r = await db.query<{ message_id: number }>(
      `select message_id from public.message_pins
        where group_id = $1 and room = $2 and squad_id is not distinct from $3
        order by pinned_at desc, message_id desc`,
      [club, room, squad],
    );
    return r.rows.map((x) => Number(x.message_id));
  });
}
async function allVisiblePins(user: string): Promise<number[]> {
  return signedIn(user, async () => {
    const r = await db.query<{ message_id: number }>(`select message_id from public.message_pins order by message_id`);
    return r.rows.map((x) => Number(x.message_id));
  });
}
async function post(user: string, room: string, squad: string | null, body: string): Promise<number> {
  await as(user);
  const r = await db.query<{ id: number }>(
    `insert into public.messages (group_id, squad_id, room, user_id, body) values ($1, $2, $3, $4, $5) returning id`,
    [club, squad, room, user, body],
  );
  return Number(r.rows[0].id);
}
const pin = (user: string, id: number) => signedIn(user, () => db.query(`select public.pin_message($1)`, [id]));
const unpin = (user: string, id: number) => signedIn(user, () => db.query(`select public.unpin_message($1)`, [id]));

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  await db.exec(SCHEMA);
  const people: [string, string, string][] = [
    [U.colten, "Colten May", "3.5"],
    [U.a30, "Amy Three", "3.0"],
    [U.b40, "Bo Four", "4.0"],
    [U.c35, "Cal Both", "3.5"],
    [U.d40, "Dee Four", "4.0"],
  ];
  for (const [id, name, skill] of people) {
    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [
      id,
      `${id}@example.com`,
      JSON.stringify({ full_name: name }),
    ]);
    await db.query(`update public.profiles set skill_level = $2 where id = $1`, [id, skill]);
  }
  for (const m of EARLIER) await db.exec(m);
  await db.query(`insert into public.app_owners (user_id) values ($1)`, [U.colten]);
  club = (await db.query<{ id: string }>(`select id from public.groups where slug = 'ballers'`)).rows[0].id;
  sq30 = (await db.query<{ id: string }>(`select id from public.squads where slug = '30-35'`)).rows[0].id;
  sq40 = (await db.query<{ id: string }>(`select id from public.squads where slug = '35-40'`)).rows[0].id;
  await db.query(`update public.group_members set role = 'admin' where user_id = $1`, [U.b40]);

  msg.club1 = await post(U.a30, "general", null, "club hello");
  msg.club2 = await post(U.c35, "general", null, "club rules");
  msg.sq30 = await post(U.a30, "general", sq30, "3.0 squad note");
  msg.sq40 = await post(U.d40, "general", sq40, "4.0 squad note");
  msg.day40 = await post(U.d40, "day-2026-12-10", sq40, "4.0 day note");
  msg.day30 = await post(U.a30, "day-2026-12-10", sq30, "3.0 day note");
  msg.combined = await post(U.c35, "day-2026-12-11", null, "combined day note");

  await db.exec(M006);
  await db.exec(M006); // safe to run twice
});

describe("migration 006: admin pins", () => {
  it("runs a third time cleanly and keeps existing pins", async () => {
    await pin(U.colten, msg.club1);
    await db.exec(M006);
    expect(await pinnedIds(U.a30, "general", null)).toContain(msg.club1);
    await unpin(U.colten, msg.club1);
  });

  it("an admin pins and unpins in the club chat", async () => {
    await pin(U.b40, msg.club1);
    expect(await pinnedIds(U.a30, "general", null)).toEqual([msg.club1]);
    await unpin(U.b40, msg.club1);
    expect(await pinnedIds(U.a30, "general", null)).toEqual([]);
  });

  it("an admin can pin in squad chats, day chats and a combined day's chat", async () => {
    await pin(U.colten, msg.sq30);
    await pin(U.b40, msg.sq40);
    await pin(U.b40, msg.day30);
    await pin(U.colten, msg.combined);
    expect(await pinnedIds(U.a30, "general", sq30)).toEqual([msg.sq30]);
    expect(await pinnedIds(U.d40, "general", sq40)).toEqual([msg.sq40]);
    expect(await pinnedIds(U.a30, "day-2026-12-10", sq30)).toEqual([msg.day30]);
    expect(await pinnedIds(U.d40, "day-2026-12-11", null)).toEqual([msg.combined]);
    for (const id of [msg.sq30, msg.sq40, msg.day30, msg.combined]) await unpin(U.colten, id);
  });

  it("an admin can pin in a squad chat they're not in", async () => {
    // b40 is a club admin but not in the 3.0 – 3.5 squad.
    await pin(U.b40, msg.sq30);
    expect(await pinnedIds(U.a30, "general", sq30)).toEqual([msg.sq30]);
    await unpin(U.b40, msg.sq30);
  });

  it("a member can't pin or unpin with the functions", async () => {
    await expect(pin(U.a30, msg.club1)).rejects.toThrow(/Only an admin can pin/);
    await pin(U.colten, msg.club1);
    await expect(unpin(U.a30, msg.club1)).rejects.toThrow(/Only an admin can unpin/);
    expect(await pinnedIds(U.a30, "general", null)).toEqual([msg.club1]);
    await unpin(U.colten, msg.club1);
  });

  it("a member can't pin, unpin or move a pin by writing the table", async () => {
    await expect(
      signedIn(U.a30, () =>
        db.query(
          `insert into public.message_pins (message_id, group_id, squad_id, room, pinned_by) values ($1, $2, null, 'general', $3)`,
          [msg.club2, club, U.a30],
        ),
      ),
    ).rejects.toThrow(/permission denied|row-level security/);
    await pin(U.colten, msg.club2);
    await signedIn(U.a30, async () => {
      await db.query(`delete from public.message_pins where message_id = $1`, [msg.club2]).catch(() => null);
      await db.query(`update public.message_pins set room = 'x' where message_id = $1`, [msg.club2]).catch(() => null);
    });
    expect(await pinnedIds(U.a30, "general", null)).toEqual([msg.club2]);
    // Even an admin goes through the functions, not the table.
    await expect(
      signedIn(U.b40, () => db.query(`delete from public.message_pins where message_id = $1`, [msg.club2])),
    ).rejects.toThrow(/permission denied/);
    await unpin(U.colten, msg.club2);
  });

  it("a signed-out visitor can't pin and sees no pins", async () => {
    await pin(U.colten, msg.club1);
    await as(null);
    await db.exec(`set role anon`);
    try {
      await expect(db.query(`select public.pin_message($1)`, [msg.club2])).rejects.toThrow();
      await expect(db.query(`select * from public.message_pins`)).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec(`reset role`);
    }
    await unpin(U.colten, msg.club1);
  });

  it("pins are only visible to people who can see that room", async () => {
    await pin(U.colten, msg.club1);
    await pin(U.colten, msg.sq30);
    await pin(U.colten, msg.sq40);
    await pin(U.colten, msg.day40);
    await pin(U.colten, msg.day30);
    await pin(U.colten, msg.combined);
    // a30 (3.0 only): club, own squad, own day, combined day. Not the 4.0 squad or its day chat.
    expect(await allVisiblePins(U.a30)).toEqual([msg.club1, msg.sq30, msg.day30, msg.combined].sort((x, y) => x - y));
    // d40 (4.0 only): club, own squad and day, combined day, and 3.0 day chats (can join as a guest). Not the 3.0 squad chat.
    expect(await allVisiblePins(U.d40)).toEqual(
      [msg.club1, msg.sq40, msg.day40, msg.day30, msg.combined].sort((x, y) => x - y),
    );
    // c35 (both squads) sees everything.
    expect((await allVisiblePins(U.c35)).length).toBe(6);
    for (const id of [msg.club1, msg.sq30, msg.sq40, msg.day40, msg.day30, msg.combined]) await unpin(U.colten, id);
  });

  it("the pin takes the room from the message, not from the caller", async () => {
    await pin(U.colten, msg.sq40);
    const r = await db.query<{ room: string; squad_id: string | null; group_id: string; pinned_by: string }>(
      `select room, squad_id, group_id, pinned_by from public.message_pins where message_id = $1`,
      [msg.sq40],
    );
    expect(r.rows[0]).toEqual({ room: "general", squad_id: sq40, group_id: club, pinned_by: U.colten });
    await unpin(U.colten, msg.sq40);
  });

  it("a pin stays until unpinned, even days later and after new messages", async () => {
    await pin(U.colten, msg.club2);
    await db.query(`update public.message_pins set pinned_at = now() - interval '90 days' where message_id = $1`, [msg.club2]);
    for (let i = 0; i < 5; i++) await post(U.a30, "general", null, `later ${i}`);
    expect(await pinnedIds(U.c35, "general", null)).toEqual([msg.club2]);
    // Pinning again doesn't fail, doesn't duplicate, and keeps it pinned.
    await pin(U.b40, msg.club2);
    expect(await pinnedIds(U.c35, "general", null)).toEqual([msg.club2]);
    await unpin(U.colten, msg.club2);
    expect(await pinnedIds(U.c35, "general", null)).toEqual([]);
    // Unpinning something that isn't pinned is fine.
    await unpin(U.colten, msg.club2);
  });

  it("several pins come back newest pin first", async () => {
    await pin(U.colten, msg.club2);
    await db.query(`update public.message_pins set pinned_at = now() - interval '1 hour' where message_id = $1`, [msg.club2]);
    await pin(U.colten, msg.club1);
    expect(await pinnedIds(U.a30, "general", null)).toEqual([msg.club1, msg.club2]);
    await unpin(U.colten, msg.club1);
    await unpin(U.colten, msg.club2);
  });

  it("deleting a pinned message removes its pin", async () => {
    const id = await post(U.a30, "general", null, "short lived");
    await pin(U.colten, id);
    await signedIn(U.a30, () => db.query(`delete from public.messages where id = $1`, [id]));
    expect(await pinnedIds(U.a30, "general", null)).toEqual([]);
  });

  it("pinning a message that doesn't exist says so", async () => {
    await expect(pin(U.colten, 999999)).rejects.toThrow(/Message not found/);
  });

  it("pins are in the live updates feed", async () => {
    const r = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'message_pins'`,
    );
    expect(r.rows[0].n).toBe(1);
  });
});
