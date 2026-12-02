// Stress-test fixes in migration 006: day lock at 5:00am, server-set chat times and real rooms only,
// alerts sent once, combine/split change log, and clean removal of members.
// Runs the schema, migrations 002 to 005, then 006 twice in PGlite as real signed-in users.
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
  colten: "00000000-0000-0000-0000-000000000001", // 3.5, app owner
  amy: "00000000-0000-0000-0000-000000000002", // 3.0
  bo: "00000000-0000-0000-0000-000000000003", // 4.0, club admin
  cal: "00000000-0000-0000-0000-000000000004", // 3.5, both squads
  dee: "00000000-0000-0000-0000-000000000005", // 4.0
  eve: "00000000-0000-0000-0000-000000000006", // 3.0
};

let db: PGlite;
let club: string;
let sq30: string;
let sq40: string;
let oldFuture: number; // a message dated in the future before 006 ran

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
    await as(null);
  }
}
async function denverDay(n: number): Promise<string> {
  const r = await db.query<{ d: string }>(
    `select to_char((now() at time zone 'America/Denver')::date + $1::int, 'YYYY-MM-DD') as d`,
    [n],
  );
  return r.rows[0].d;
}
/** Sign up or change status as that user, with row level security on. */
function tap(user: string, date: string, squad: string | null, status: "in" | "out" = "in") {
  return signedIn(user, () =>
    db.query(
      `insert into public.day_rsvps (group_id, squad_id, play_date, user_id, status) values ($1, $2, $3, $4, $5)
       on conflict (group_id, play_date, user_id) do update set squad_id = excluded.squad_id, status = excluded.status`,
      [club, squad, date, user, status],
    ),
  );
}
/** A row written straight to the table (like the SQL Editor), skipping the checks. */
async function rawRsvp(user: string, date: string, squad: string | null, status = "in", guest = false) {
  await as(null);
  await db.query(
    `insert into public.day_rsvps (group_id, squad_id, play_date, user_id, status, guest) values ($1, $2, $3, $4, $5, $6)
     on conflict (group_id, play_date, user_id) do update set squad_id = excluded.squad_id, status = excluded.status, guest = excluded.guest`,
    [club, squad, date, user, status, guest],
  );
}
async function rsvp(user: string, date: string) {
  const r = await db.query<{ status: string; squad_id: string | null }>(
    `select status, squad_id from public.day_rsvps where group_id = $1 and play_date = $2 and user_id = $3`,
    [club, date, user],
  );
  return r.rows[0] ?? null;
}
async function guestOf(user: string, date: string): Promise<boolean> {
  const r = await db.query<{ guest: boolean }>(
    `select guest from public.day_rsvps where group_id = $1 and play_date = $2 and user_id = $3`,
    [club, date, user],
  );
  return r.rows[0].guest;
}
async function squadsOf(user: string): Promise<string[]> {
  const r = await db.query<{ slug: string }>(
    `select s.slug from public.squad_members m join public.squads s on s.id = m.squad_id where m.user_id = $1 order by s.sort`,
    [user],
  );
  return r.rows.map((x) => x.slug);
}
async function inClub(user: string): Promise<boolean> {
  const r = await db.query(`select 1 from public.group_members where group_id = $1 and user_id = $2`, [club, user]);
  return r.rows.length > 0;
}
const rpc = (user: string, sql: string, params: unknown[] = []) => signedIn(user, () => db.query(sql, params));
async function inviteCode(): Promise<string> {
  return (await db.query<{ c: string }>(`select invite_code as c from public.groups where id = $1`, [club])).rows[0].c;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  await db.exec(SCHEMA);
  const people: [string, string, string][] = [
    [U.colten, "Colten May", "3.5"],
    [U.amy, "Amy Three", "3.0"],
    [U.bo, "Bo Four", "4.0"],
    [U.cal, "Cal Both", "3.5"],
    [U.dee, "Dee Four", "4.0"],
    [U.eve, "Eve Three", "3.0"],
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
  await db.query(`update public.group_members set role = 'admin' where user_id = $1`, [U.bo]);
  // Before the fix, a member could post a message dated years ahead, and it stayed at the top.
  await as(U.amy);
  oldFuture = Number(
    (
      await db.query<{ id: number }>(
        `insert into public.messages (group_id, room, user_id, body, created_at) values ($1, 'general', $2, 'from the future', '2030-01-01') returning id`,
        [club, U.amy],
      )
    ).rows[0].id,
  );
  await as(null);

  await db.exec(M006);
  await db.exec(M006); // safe to run twice
}, 60_000);

describe("bug 5: days lock at 5:00am Denver", () => {
  const locked = async (d: string, at: string) =>
    (await db.query<{ ok: boolean }>(`select public.day_locked($1::date, $2::timestamptz) as ok`, [d, at])).rows[0].ok;

  it("locks at 5:00am Denver on the day, in winter and summer time", async () => {
    expect(await locked("2026-12-03", "2026-12-02 22:00:00-07")).toBe(false);
    expect(await locked("2026-12-03", "2026-12-03 04:59:59-07")).toBe(false);
    expect(await locked("2026-12-03", "2026-12-03 05:00:00-07")).toBe(true);
    expect(await locked("2026-12-03", "2026-12-04 01:00:00-07")).toBe(true);
    expect(await locked("2026-07-01", "2026-07-01 04:59:00-06")).toBe(false);
    expect(await locked("2026-07-01", "2026-07-01 05:00:00-06")).toBe(true);
  });

  it("refuses In for a past day", async () => {
    await expect(tap(U.amy, await denverDay(-1), sq30)).rejects.toThrow(/closed at 5:00am/);
  });

  it("refuses Out for a past day, and changing a past row to another day", async () => {
    const y = await denverDay(-2);
    await rawRsvp(U.eve, y, sq30, "in");
    await expect(tap(U.eve, y, sq30, "out")).rejects.toThrow(/closed at 5:00am/);
    expect((await rsvp(U.eve, y)).status).toBe("in");
    const t = await denverDay(3);
    await expect(
      rpc(U.eve, `update public.day_rsvps set play_date = $3 where play_date = $1 and user_id = $2`, [y, U.eve, t]),
    ).rejects.toThrow(/closed at 5:00am/);
  });

  it("a member can't delete their row for a past day", async () => {
    const y = await denverDay(-3);
    await rawRsvp(U.eve, y, sq30, "in");
    const res = await rpc(U.eve, `delete from public.day_rsvps where play_date = $1 and user_id = $2`, [y, U.eve]);
    expect(res.affectedRows ?? 0).toBe(0);
    expect(await rsvp(U.eve, y)).not.toBeNull();
  });

  it("still allows In and Out for tomorrow", async () => {
    const t = await denverDay(1);
    await tap(U.eve, t, sq30, "in");
    await tap(U.eve, t, sq30, "out");
    expect((await rsvp(U.eve, t)).status).toBe("out");
  });

  it("the SQL Editor (no signed-in user) can still fix past rows", async () => {
    const y = await denverDay(-4);
    await rawRsvp(U.eve, y, sq30, "out");
    expect((await rsvp(U.eve, y)).status).toBe("out");
  });
});

describe("bug 2: chat times and rooms", () => {
  const post = (user: string, room: string, squad: string | null, extra = "") =>
    signedIn(user, () =>
      db.query<{ id: number; created_at: string }>(
        `insert into public.messages (group_id, squad_id, room, user_id, body${extra ? ", created_at" : ""})
         values ($1, $2, $3, $4, 'hi'${extra ? ", $5" : ""}) returning id, created_at::text`,
        extra ? [club, squad, room, user, extra] : [club, squad, room, user],
      ),
    );

  it("the server sets the message time, so a phone can't date a message in 2030", async () => {
    const r = await post(U.amy, "general", null, "2030-01-01");
    const age = await db.query<{ s: number }>(
      `select abs(extract(epoch from now() - created_at))::float as s from public.messages where id = $1`,
      [r.rows[0].id],
    );
    expect(age.rows[0].s).toBeLessThan(60);
  });

  it("brings an already future-dated message back to now", async () => {
    const r = await db.query<{ future: boolean }>(
      `select created_at > now() + interval '1 minute' as future from public.messages where id = $1`,
      [oldFuture],
    );
    expect(r.rows[0].future).toBe(false);
  });

  it("accepts the real rooms", async () => {
    await post(U.amy, "general", null);
    await post(U.amy, "squad", sq30);
    await post(U.amy, `day-${await denverDay(1)}`, sq30);
    await post(U.amy, `day-${await denverDay(1)}`, null);
  });

  it("refuses made-up rooms", async () => {
    await expect(post(U.amy, "secret", null)).rejects.toThrow(/That chat doesn't exist/);
    await expect(post(U.amy, "day-2026-13-45", null)).rejects.toThrow(/That chat doesn't exist/);
    await expect(post(U.amy, "day-tomorrow", null)).rejects.toThrow(/That chat doesn't exist/);
    await expect(post(U.amy, "general", sq30)).rejects.toThrow(/That chat doesn't exist/);
    await expect(post(U.amy, "squad", null)).rejects.toThrow(/That chat doesn't exist/);
  });
});

describe("bugs 1 and 2: each alert goes out once", () => {
  it("claim_alert says yes the first time and no after that", async () => {
    await as(null);
    const first = await db.query<{ ok: boolean }>(`select public.claim_alert('chat:1') as ok`);
    const again = await db.query<{ ok: boolean }>(`select public.claim_alert('chat:1') as ok`);
    const other = await db.query<{ ok: boolean }>(`select public.claim_alert('chat:2') as ok`);
    expect([first.rows[0].ok, again.rows[0].ok, other.rows[0].ok]).toEqual([true, false, true]);
  });

  it("members can't claim alerts or read or clear the sent list", async () => {
    await expect(rpc(U.amy, `select public.claim_alert('drop:x')`)).rejects.toThrow(/permission denied/);
    await expect(rpc(U.amy, `select * from public.sent_alerts`)).rejects.toThrow(/permission denied/);
    await expect(rpc(U.amy, `delete from public.sent_alerts`)).rejects.toThrow(/permission denied/);
  });

  it("logs each real combine and split once, with who did it", async () => {
    const d = await denverDay(9);
    await rpc(U.bo, `select public.combine_day($1, $2)`, [club, d]);
    await rpc(U.bo, `select public.combine_day($1, $2)`, [club, d]); // already combined: no new change
    await rpc(U.colten, `select public.uncombine_day($1, $2)`, [club, d]);
    await rpc(U.colten, `select public.uncombine_day($1, $2)`, [club, d]); // already split: no new change
    const r = await db.query<{ kind: string; changed_by: string }>(
      `select kind, changed_by from public.day_changes where group_id = $1 and play_date = $2 order by id`,
      [club, d],
    );
    expect(r.rows).toEqual([
      { kind: "combined", changed_by: U.bo },
      { kind: "split", changed_by: U.colten },
    ]);
  });

  it("members can't read or write the change log", async () => {
    await expect(rpc(U.amy, `select * from public.day_changes`)).rejects.toThrow(/permission denied/);
  });
});

describe("bug 3: removing members", () => {
  it("taking someone out of a squad clears their upcoming sign-ups on that list, and keeps the past", async () => {
    const t = await denverDay(2);
    const later = await denverDay(10);
    const y = await denverDay(-1);
    await tap(U.amy, t, sq30);
    await tap(U.amy, later, sq30);
    await rawRsvp(U.amy, y, sq30, "in");
    await rpc(U.bo, `select public.set_squad($1, $2, false)`, [U.amy, sq30]);
    expect(await rsvp(U.amy, t)).toBeNull();
    expect(await rsvp(U.amy, later)).toBeNull();
    expect((await rsvp(U.amy, y)).status).toBe("in");
    await rpc(U.bo, `select public.set_squad($1, $2, true)`, [U.amy, sq30]);
  });

  it("someone in both squads taken off 3.0 – 3.5 keeps 3.5 – 4.0 days and stays on 3.0 – 3.5 days only as a guest", async () => {
    const a = await denverDay(3);
    const b = await denverDay(4);
    await tap(U.cal, a, sq30);
    await tap(U.cal, b, sq40);
    expect((await guestOf(U.cal, a))).toBe(false);
    await rpc(U.bo, `select public.set_squad($1, $2, false)`, [U.cal, sq30]);
    expect((await rsvp(U.cal, a)).status).toBe("in");
    expect(await guestOf(U.cal, a)).toBe(true);
    expect((await rsvp(U.cal, b)).status).toBe("in");
    await rpc(U.bo, `select public.set_squad($1, $2, false)`, [U.cal, sq40]);
    expect(await rsvp(U.cal, b)).toBeNull();
    await rpc(U.bo, `select public.set_squad($1, $2, true)`, [U.cal, sq40]);
    await rpc(U.bo, `select public.set_squad($1, $2, true)`, [U.cal, sq30]);
  });

  it("a guest taken out of the 3.5 – 4.0 squad loses their guest spots", async () => {
    const a = await denverDay(5);
    await tap(U.dee, a, sq30); // guest on a 3.0 – 3.5 day
    expect((await rsvp(U.dee, a)).status).toBe("in");
    await rpc(U.bo, `select public.set_squad($1, $2, false)`, [U.dee, sq40]);
    expect(await rsvp(U.dee, a)).toBeNull();
    await rpc(U.bo, `select public.set_squad($1, $2, true)`, [U.dee, sq40]);
  });

  it("on a combined day, someone still in a squad keeps their spot", async () => {
    const d = await denverDay(6);
    await rpc(U.bo, `select public.combine_day($1, $2)`, [club, d]);
    await tap(U.cal, d, sq30);
    await rpc(U.bo, `select public.set_squad($1, $2, false)`, [U.cal, sq30]);
    expect((await rsvp(U.cal, d))?.status).toBe("in");
    await rpc(U.bo, `select public.set_squad($1, $2, true)`, [U.cal, sq30]);
  });

  it("Remove from club takes them off every upcoming list and out of their squads, and keeps the past", async () => {
    const t = await denverDay(2);
    const y = await denverDay(-1);
    await tap(U.dee, t, sq40);
    await rawRsvp(U.dee, y, sq40, "in");
    await rpc(U.bo, `select public.remove_member($1, $2)`, [club, U.dee]);
    expect(await inClub(U.dee)).toBe(false);
    expect(await squadsOf(U.dee)).toEqual([]);
    expect(await rsvp(U.dee, t)).toBeNull();
    expect((await rsvp(U.dee, y)).status).toBe("in");
  });

  it("coming back with the invite link needs a new squad approval", async () => {
    await rpc(U.dee, `select public.join_group($1)`, [await inviteCode()]);
    expect(await inClub(U.dee)).toBe(true);
    expect(await squadsOf(U.dee)).toEqual([]);
    await expect(tap(U.dee, await denverDay(2), sq40)).rejects.toThrow(/approve your squad/);
  });

  it("an admin deleting the member row directly cleans up the same way", async () => {
    await rpc(U.bo, `select public.set_squad($1, $2, true)`, [U.dee, sq40]);
    const t = await denverDay(3);
    await tap(U.dee, t, sq40);
    await rpc(U.bo, `delete from public.group_members where group_id = $1 and user_id = $2`, [club, U.dee]);
    expect(await squadsOf(U.dee)).toEqual([]);
    expect(await rsvp(U.dee, t)).toBeNull();
  });

  it("only admins can remove members, and not themselves", async () => {
    await expect(rpc(U.amy, `select public.remove_member($1, $2)`, [club, U.eve])).rejects.toThrow(/Only an admin/);
    await expect(rpc(U.bo, `select public.remove_member($1, $2)`, [club, U.bo])).rejects.toThrow(/can't remove yourself/);
    expect(await inClub(U.eve)).toBe(true);
  });

  it("the app owner can't be removed or lose admin", async () => {
    await expect(rpc(U.bo, `select public.remove_member($1, $2)`, [club, U.colten])).rejects.toThrow(/app owner/);
    await expect(
      rpc(U.bo, `delete from public.group_members where group_id = $1 and user_id = $2`, [club, U.colten]),
    ).rejects.toThrow(/app owner/);
    await expect(rpc(U.bo, `select public.set_role($1, $2, 'member')`, [club, U.colten])).rejects.toThrow(/app owner/);
    expect(await inClub(U.colten)).toBe(true);
    const r = await db.query<{ role: string }>(`select role from public.group_members where group_id = $1 and user_id = $2`, [
      club,
      U.colten,
    ]);
    expect(r.rows[0].role).toBe("admin");
  });

  it("admins can still make and remove other admins", async () => {
    await rpc(U.colten, `select public.set_role($1, $2, 'admin')`, [club, U.amy]);
    await rpc(U.bo, `select public.set_role($1, $2, 'member')`, [club, U.amy]);
    const r = await db.query<{ role: string }>(`select role from public.group_members where user_id = $1`, [U.amy]);
    expect(r.rows[0].role).toBe("member");
  });

  it("members can see who the app owner is, so the app can hide Remove for them", async () => {
    const r = await rpc(U.amy, `select * from public.club_owner_ids($1) as id`, [club]);
    expect(r.rows.map((x) => (x as { id: string }).id)).toEqual([U.colten]);
  });

  it("New invite code makes the old link stop working (admins only)", async () => {
    const old = await inviteCode();
    await expect(rpc(U.amy, `select public.reset_invite_code($1)`, [club])).rejects.toThrow(/Only an admin/);
    const r = await rpc(U.bo, `select public.reset_invite_code($1) as code`, [club]);
    const code = (r.rows[0] as { code: string }).code;
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    expect(code).not.toBe(old);
    expect(await inviteCode()).toBe(code);
    await db.query(`insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000099', 'new@example.com')`);
    await expect(rpc("00000000-0000-0000-0000-000000000099", `select public.join_group($1)`, [old])).rejects.toThrow(
      /didn't work/,
    );
    await rpc("00000000-0000-0000-0000-000000000099", `select public.join_group($1)`, [code]);
  });
});
