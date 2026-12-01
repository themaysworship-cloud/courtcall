// Runs the real Supabase schema plus migration 005 in PGlite (Postgres inside Node),
// with small stand-ins for Supabase's auth, storage and realtime pieces.
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const SCHEMA = readFileSync(path.join(root, "supabase/schema.sql"), "utf8");
const M005 = readFileSync(path.join(root, "supabase/migrations/005_groups_ryvl.sql"), "utf8");
// The live database has the base schema plus migrations 002 to 004.
const EARLIER = ["002_daily_opt_in.sql", "003_notifications.sql", "004_chat_extras.sql"].map((f) =>
  readFileSync(path.join(root, "supabase/migrations", f), "utf8"),
);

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
  -- Like Supabase: signed-in users have table rights, and row level security decides what they can touch.
  grant usage on schema public, auth to authenticated;
  grant execute on function auth.uid() to authenticated;
  alter default privileges in schema public grant all on tables to authenticated;
  alter default privileges in schema public grant all on sequences to authenticated;
`;

const U = {
  colten: "00000000-0000-0000-0000-000000000001", // 3.5, app owner
  a30: "00000000-0000-0000-0000-000000000002", // 3.0
  b40: "00000000-0000-0000-0000-000000000003", // 4.0
  c35: "00000000-0000-0000-0000-000000000004", // 3.5
  nos: "00000000-0000-0000-0000-000000000005", // no skill yet
  d30: "00000000-0000-0000-0000-000000000006", // 3.0
};

let db: PGlite;

/** A date N days from today in Denver, as YYYY-MM-DD. */
async function denverDay(n: number): Promise<string> {
  const r = await db.query<{ d: string }>(
    `select to_char((now() at time zone 'America/Denver')::date + $1::int, 'YYYY-MM-DD') as d`,
    [n],
  );
  return r.rows[0].d;
}
async function as(user: string | null) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user ?? ""]);
}
async function count(table: string): Promise<number> {
  const r = await db.query<{ n: number }>(`select count(*)::int as n from ${table}`);
  return r.rows[0].n;
}
async function squadId(slug: string): Promise<string> {
  const r = await db.query<{ id: string }>(`select id from public.squads where slug = $1`, [slug]);
  return r.rows[0].id;
}
async function clubId(): Promise<string> {
  const r = await db.query<{ id: string }>(`select id from public.groups where slug = 'ballers'`);
  return r.rows[0].id;
}
async function signUp(user: string, date: string, squadSlug: string | null, status: "in" | "out" = "in") {
  await as(user);
  const sq = squadSlug ? await squadId(squadSlug) : null;
  await db.query(
    `insert into public.day_rsvps (group_id, squad_id, play_date, user_id, status) values ($1, $2, $3, $4, $5)
     on conflict (group_id, play_date, user_id) do update set squad_id = excluded.squad_id, status = excluded.status`,
    [await clubId(), sq, date, user, status],
  );
}
async function row(user: string, date: string) {
  const r = await db.query<{ squad: string | null; guest: boolean; status: string; updated_at: string }>(
    `select s.slug as squad, r.guest, r.status, r.updated_at::text as updated_at
       from public.day_rsvps r left join public.squads s on s.id = r.squad_id
      where r.play_date = $1 and r.user_id = $2`,
    [date, user],
  );
  return r.rows[0];
}
const TABLES = [
  "public.groups",
  "public.group_members",
  "public.squads",
  "public.squad_members",
  "public.combined_days",
  "public.day_rsvps",
  "public.messages",
  "public.court_notices",
];

let upcoming: string; // had sign-ups before the migration
let past: string;
let counts1: Record<string, number>;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  await db.exec(SCHEMA);
  for (const m of EARLIER) await db.exec(m);
  // People already using the app before the change.
  const people: [string, string, string | null][] = [
    [U.colten, "Colten May", "3.5"],
    [U.a30, "Amy Three", "3.0"],
    [U.b40, "Bo Four", "4.0"],
    [U.c35, "Cal Both", "3.5"],
    [U.nos, "Nora New", null],
  ];
  for (const [id, name, skill] of people) {
    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [
      id,
      `${id}@example.com`,
      JSON.stringify({ full_name: name }),
    ]);
    await db.query(`update public.profiles set skill_level = $2 where id = $1`, [id, skill]);
  }
  upcoming = await denverDay(2);
  past = await denverDay(-3);
  for (const [i, id] of [U.a30, U.b40, U.c35, U.nos].entries()) {
    await db.query(`insert into public.day_rsvps (play_date, user_id, status) values ($1, $2, 'in')`, [upcoming, id]);
    await db.query(`update public.day_rsvps set updated_at = now() + make_interval(secs => $3) where play_date = $1 and user_id = $2`, [upcoming, id, i]);
    await db.query(`insert into public.day_rsvps (play_date, user_id, status) values ($1, $2, 'in')`, [past, id]);
  }
  await db.query(`insert into public.messages (room, user_id, body) values ('general', $1, 'hi all'), ($2, $1, 'see you')`, [
    U.a30,
    `day-${upcoming}`,
  ]);
  await db.query(`insert into public.court_notices (play_date, user_id) values ($1, $2)`, [upcoming, U.a30]);

  await db.exec(M005);
  // Colten adds himself as owner after the first run (the README step), then reruns.
  await db.query(`insert into public.app_owners (user_id) values ($1)`, [U.colten]);
  counts1 = {};
  for (const t of TABLES) counts1[t] = await count(t);
}, 60_000);

describe("migration 005", () => {
  it("runs a second time cleanly and changes no row counts (review case 1)", async () => {
    await db.exec(M005);
    for (const t of TABLES) expect({ t, n: await count(t) }).toEqual({ t, n: counts1[t] });
  });

  it("names the club RYVL RIVALS with two squads", async () => {
    const g = await db.query<{ name: string }>(`select name from public.groups where slug = 'ballers'`);
    expect(g.rows[0].name).toBe("RYVL RIVALS");
    const s = await db.query<{ slug: string; name: string; fits: string[] }>(
      `select slug, name, fits from public.squads order by sort`,
    );
    expect(s.rows).toEqual([
      { slug: "30-35", name: "3.0 – 3.5", fits: ["3.0", "3.5"] },
      { slug: "35-40", name: "3.5 – 4.0", fits: ["3.5", "4.0"] },
    ]);
  });

  it("drops the unused RYVL tables", async () => {
    const r = await db.query(`select 1 from information_schema.tables where table_name in ('ryvl_signups', 'ryvl_notices')`);
    expect(r.rows).toHaveLength(0);
  });

  it("places existing members by skill, with 3.5s in both", async () => {
    const r = await db.query<{ user_id: string; slug: string; status: string }>(
      `select m.user_id, s.slug, m.status from public.squad_members m join public.squads s on s.id = m.squad_id order by m.user_id, s.sort`,
    );
    expect(r.rows).toEqual([
      { user_id: U.colten, slug: "30-35", status: "approved" },
      { user_id: U.colten, slug: "35-40", status: "approved" },
      { user_id: U.a30, slug: "30-35", status: "approved" },
      { user_id: U.b40, slug: "35-40", status: "approved" },
      { user_id: U.c35, slug: "30-35", status: "approved" },
      { user_id: U.c35, slug: "35-40", status: "approved" },
    ]);
  });

  it("member with no skill is in the club with no squad, and upcoming sign-up dates are combined (review case 5)", async () => {
    const m = await db.query(`select 1 from public.group_members where user_id = $1`, [U.nos]);
    expect(m.rows).toHaveLength(1);
    const sq = await db.query(`select 1 from public.squad_members where user_id = $1`, [U.nos]);
    expect(sq.rows).toHaveLength(0);
    const c = await db.query<{ d: string }>(`select to_char(play_date, 'YYYY-MM-DD') as d from public.combined_days order by 1`);
    expect(c.rows.map((r) => r.d)).toEqual([upcoming]);
    expect((await row(U.nos, upcoming)).status).toBe("in");
    // Everyone's place in line is kept.
    const order = await db.query<{ user_id: string }>(
      `select user_id from public.day_rsvps where play_date = $1 order by updated_at`,
      [upcoming],
    );
    expect(order.rows.map((r) => r.user_id)).toEqual([U.a30, U.b40, U.c35, U.nos]);
  });

  it("gives existing sign-ups a squad, and keeps chat in the club", async () => {
    expect((await row(U.a30, upcoming)).squad).toBe("30-35");
    expect((await row(U.b40, upcoming)).squad).toBe("35-40");
    expect((await row(U.nos, upcoming)).squad).toBeNull();
    const msgs = await db.query<{ n: number }>(
      `select count(*)::int as n from public.messages where group_id = $1 and squad_id is null`,
      [await clubId()],
    );
    expect(msgs.rows[0].n).toBe(2);
  });

  it("makes the app owner an admin", async () => {
    const r = await db.query<{ role: string }>(`select role from public.group_members where user_id = $1`, [U.colten]);
    expect(r.rows[0].role).toBe("admin");
    await as(U.colten);
    const a = await db.query<{ ok: boolean }>(`select public.is_admin($1) as ok`, [await clubId()]);
    expect(a.rows[0].ok).toBe(true);
    await as(U.a30);
    const b = await db.query<{ ok: boolean }>(`select public.is_admin($1) as ok`, [await clubId()]);
    expect(b.rows[0].ok).toBe(false);
  });

  it("stamps sign-up time with the server clock, not the phone's", async () => {
    const d = await denverDay(20);
    await as(U.a30);
    await db.query(
      `insert into public.day_rsvps (group_id, squad_id, play_date, user_id, status, updated_at) values ($1, $2, $3, $4, 'in', '2000-01-01')`,
      [await clubId(), await squadId("30-35"), d, U.a30],
    );
    expect((await row(U.a30, d)).updated_at.startsWith("2000")).toBe(false);
  });

  it("rejects a second sign-up for the same date on the other squad's list (review case 2)", async () => {
    const d = await denverDay(5);
    await signUp(U.c35, d, "30-35");
    await as(U.c35);
    await expect(
      db.query(
        `insert into public.day_rsvps (group_id, squad_id, play_date, user_id, status) values ($1, $2, $3, $4, 'in')`,
        [await clubId(), await squadId("35-40"), d, U.c35],
      ),
    ).rejects.toThrow();
    await expect(signUp(U.c35, d, "35-40")).rejects.toThrow(/already/i);
    expect((await row(U.c35, d)).squad).toBe("30-35");
  });

  it("lets someone switch lists after tapping Out", async () => {
    const d = await denverDay(6);
    await signUp(U.c35, d, "30-35");
    await signUp(U.c35, d, "30-35", "out");
    await signUp(U.c35, d, "35-40");
    expect(await row(U.c35, d)).toMatchObject({ squad: "35-40", status: "in" });
  });

  it("refuses a 3.0 – 3.5-only member on a 3.5 – 4.0 day", async () => {
    await expect(signUp(U.a30, await denverDay(7), "35-40")).rejects.toThrow(/That day is for 3\.5 – 4\.0 players/);
  });

  it("sets the guest flag for a 3.5 – 4.0 member on a 3.0 – 3.5 day", async () => {
    const d = await denverDay(8);
    await signUp(U.b40, d, "30-35");
    expect(await row(U.b40, d)).toMatchObject({ squad: "30-35", guest: true });
    await signUp(U.a30, d, "30-35");
    expect((await row(U.a30, d)).guest).toBe(false);
  });

  it("ignores a guest flag sent by the phone", async () => {
    const d = await denverDay(9);
    await as(U.a30);
    await db.query(
      `insert into public.day_rsvps (group_id, squad_id, play_date, user_id, status, guest) values ($1, $2, $3, $4, 'in', true)`,
      [await clubId(), await squadId("30-35"), d, U.a30],
    );
    expect((await row(U.a30, d)).guest).toBe(false);
  });

  it("refuses an In from someone with no squad, but lets them say Out", async () => {
    const d = await denverDay(10);
    await expect(signUp(U.nos, d, "30-35")).rejects.toThrow(/approve your squad/i);
    await signUp(U.nos, d, null, "out");
    expect((await row(U.nos, d)).status).toBe("out");
  });

  it("refuses combine from a non-admin", async () => {
    await as(U.a30);
    await expect(db.query(`select public.combine_day($1, $2)`, [await clubId(), await denverDay(11)])).rejects.toThrow(
      /admin/i,
    );
  });

  it("refuses combine and undo after 5:00am Denver on that date", async () => {
    await as(U.colten);
    await expect(db.query(`select public.combine_day($1, $2)`, [await clubId(), await denverDay(-1)])).rejects.toThrow(
      /5:00/,
    );
    await expect(db.query(`select public.uncombine_day($1, $2)`, [await clubId(), past])).rejects.toThrow(/5:00/);
  });

  it("on a combined day anyone in either squad signs up and is never a guest", async () => {
    const d = await denverDay(12);
    await as(U.colten);
    await db.query(`select public.combine_day($1, $2)`, [await clubId(), d]);
    await db.query(`select public.combine_day($1, $2)`, [await clubId(), d]); // twice is fine
    await signUp(U.a30, d, "35-40"); // tapped In while looking at the other squad
    expect(await row(U.a30, d)).toMatchObject({ squad: "30-35", guest: false });
    await signUp(U.b40, d, "30-35");
    expect(await row(U.b40, d)).toMatchObject({ squad: "35-40", guest: false });
  });

  it("undoing a combine keeps everyone on their own squad's list in their original order (review case 4)", async () => {
    const d = await denverDay(13);
    await signUp(U.a30, d, "30-35");
    await signUp(U.b40, d, "35-40");
    await as(U.colten);
    await db.query(`select public.combine_day($1, $2)`, [await clubId(), d]);
    await signUp(U.c35, d, "35-40");
    await signUp(U.colten, d, "30-35");
    const before = await db.query(
      `select user_id, squad_id, updated_at from public.day_rsvps where play_date = $1 order by updated_at`,
      [d],
    );
    await as(U.colten);
    await db.query(`select public.uncombine_day($1, $2)`, [await clubId(), d]);
    const after = await db.query(
      `select user_id, squad_id, updated_at from public.day_rsvps where play_date = $1 order by updated_at`,
      [d],
    );
    expect(after.rows).toEqual(before.rows);
    expect((await row(U.a30, d)).squad).toBe("30-35");
    expect((await row(U.b40, d)).squad).toBe("35-40");
    expect((await row(U.c35, d)).squad).toBe("35-40");
    const c = await db.query(`select 1 from public.combined_days where play_date = $1`, [d]);
    expect(c.rows).toHaveLength(0);
  });

  it("won't undo a combine while someone with no squad is signed up", async () => {
    await as(U.colten);
    await expect(db.query(`select public.uncombine_day($1, $2)`, [await clubId(), upcoming])).rejects.toThrow(/no squad/i);
  });

  it("a new member requests a squad, an admin approves it, and their open sign-ups get that squad", async () => {
    await db.query(`insert into auth.users (id, email) values ($1, 'd30@example.com')`, [U.d30]);
    const code = (await db.query<{ c: string }>(`select invite_code as c from public.groups where slug = 'ballers'`)).rows[0].c;
    await as(U.d30);
    await db.query(`select public.join_group($1)`, [code]);
    await db.query(`select public.request_squad($1)`, [await squadId("30-35")]);
    let st = await db.query<{ status: string }>(`select status from public.squad_members where user_id = $1`, [U.d30]);
    expect(st.rows[0].status).toBe("pending");
    await expect(signUp(U.d30, await denverDay(14), "30-35")).rejects.toThrow(/approve your squad/i);
    await as(U.a30);
    await expect(db.query(`select public.set_squad($1, $2, true)`, [U.d30, await squadId("30-35")])).rejects.toThrow(/admin/i);
    await as(U.colten);
    await db.query(`select public.set_squad($1, $2, true)`, [U.d30, await squadId("30-35")]);
    st = await db.query<{ status: string }>(`select status from public.squad_members where user_id = $1`, [U.d30]);
    expect(st.rows[0].status).toBe("approved");
    await signUp(U.d30, await denverDay(14), "30-35");
    // Approving Nora fills in her squad on the combined day she was already signed up for.
    await as(U.colten);
    await db.query(`select public.set_squad($1, $2, true)`, [U.nos, await squadId("35-40")]);
    expect((await row(U.nos, upcoming)).squad).toBe("35-40");
  });

  it("only admins can make admins", async () => {
    await as(U.a30);
    await expect(db.query(`select public.set_role($1, $2, 'admin')`, [await clubId(), U.b40])).rejects.toThrow(/admin/i);
    await as(U.colten);
    await db.query(`select public.set_role($1, $2, 'admin')`, [await clubId(), U.b40]);
    const r = await db.query<{ role: string }>(`select role from public.group_members where user_id = $1`, [U.b40]);
    expect(r.rows[0].role).toBe("admin");
    await as(U.b40);
    const ok = await db.query<{ ok: boolean }>(`select public.is_admin($1) as ok`, [await clubId()]);
    expect(ok.rows[0].ok).toBe(true);
  });

  it("a member can't make themselves admin by writing the table", async () => {
    await as(U.a30);
    await db.exec(`set role authenticated`);
    try {
      // Row level security has no update rule here, so this changes nothing.
      const res = await db.query(`update public.group_members set role = 'admin' where user_id = $1`, [U.a30]);
      expect(res.affectedRows ?? 0).toBe(0);
      // Same for squads: no self-approval by writing the table.
      await expect(
        db.query(`insert into public.squad_members (squad_id, user_id, status) values ($1, $2, 'approved')`, [
          await squadId("35-40"),
          U.a30,
        ]),
      ).rejects.toThrow(/row-level security/);
      // And the guest/squad checks still apply as a signed-in user.
      await expect(
        db.query(`insert into public.day_rsvps (group_id, squad_id, play_date, user_id, status) values ($1, $2, $3, $4, 'in')`, [
          await clubId(),
          await squadId("35-40"),
          await denverDay(15),
          U.a30,
        ]),
      ).rejects.toThrow(/That day is for/);
    } finally {
      await db.exec(`reset role`);
    }
    const r = await db.query<{ role: string }>(`select role from public.group_members where user_id = $1`, [U.a30]);
    expect(r.rows[0].role).toBe("member");
  });
});

describe("migration 005 after a partial failure", () => {
  it("finishes cleanly when rerun after stopping halfway", async () => {
    const fresh = new PGlite();
    await fresh.exec(SUPABASE_STUBS);
    await fresh.exec(SCHEMA);
    for (const m of EARLIER) await fresh.exec(m);
    await fresh.query(`insert into auth.users (id, email) values ($1, 'x@example.com')`, [U.a30]);
    await fresh.query(`update public.profiles set skill_level = '3.0' where id = $1`, [U.a30]);
    // Stop just before the sign-up section, as if the SQL Editor hit an error there.
    const cut = M005.indexOf("-- ---------- Court In/Out");
    expect(cut).toBeGreaterThan(0);
    await fresh.exec(M005.slice(0, cut));
    await fresh.exec(M005);
    const sq = await fresh.query<{ n: number }>(`select count(*)::int as n from public.squad_members where user_id = $1`, [U.a30]);
    expect(sq.rows[0].n).toBe(1);
    const cols = await fresh.query(
      `select 1 from information_schema.columns where table_name = 'day_rsvps' and column_name in ('squad_id', 'guest')`,
    );
    expect(cols.rows).toHaveLength(2);
    await fresh.close();
  }, 60_000);
});
