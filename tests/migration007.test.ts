// Runs the real schema and migrations 002 to 006 in PGlite with live-like data, then 007 twice,
// and checks every new rule as the signed-in user it applies to (row level security on).
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const SCHEMA = read("supabase/schema.sql");
const EARLIER = [
  "002_daily_opt_in.sql",
  "003_notifications.sql",
  "004_chat_extras.sql",
  "005_groups_ryvl.sql",
  "006_pins_and_about.sql",
].map((f) => read(`supabase/migrations/${f}`));
const M007 = read("supabase/migrations/007_members_and_messages.sql");

const SUPABASE_STUBS = `
  create role authenticated;
  create role anon;
  create role service_role;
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
  grant usage on schema public, auth, storage to authenticated;
  grant execute on function auth.uid() to authenticated;
  grant select, insert on storage.objects to authenticated;
  alter default privileges in schema public grant all on tables to authenticated;
  alter default privileges in schema public grant all on sequences to authenticated;
`;

const U = {
  colten: "00000000-0000-0000-0000-000000000001", // app owner (admin), 3.5, both squads
  amy: "00000000-0000-0000-0000-000000000002", // 3.0 member
  bo: "00000000-0000-0000-0000-000000000003", // 4.0, club admin
  cal: "00000000-0000-0000-0000-000000000004", // 3.5 member, both squads
  dee: "00000000-0000-0000-0000-000000000005", // 4.0 member
  eve: "00000000-0000-0000-0000-000000000006", // 3.0 member
  newbie: "00000000-0000-0000-0000-000000000007", // joins with the invite code after 007
  nosy: "00000000-0000-0000-0000-000000000008", // signed up, never joined
};

let db: PGlite;
let club: string;
let code: string;
let sq30: string;
let sq40: string;

async function as(user: string | null) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user ?? ""]);
}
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
const q = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) =>
  signedIn(user, async () => (await db.query<T>(sql, params)).rows);
const count = async (user: string, sql: string, params: unknown[] = []) =>
  Number((await q<{ n: number }>(user, `select count(*)::int as n from (${sql}) x`, params))[0].n);
const rpc = (user: string, sql: string, params: unknown[] = []) => q(user, `select ${sql}`, params);

// Dates relative to now in Denver, so the tests don't age.
let tomorrow: string;
let yesterday: string;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  await db.exec(SCHEMA);
  const people: [string, string, string, string][] = [
    [U.colten, "Colten May", "3.5", "7195550101"],
    [U.amy, "Amy Three", "3.0", "7195550102"],
    [U.bo, "Bo Four", "4.0", "7195550103"],
    [U.cal, "Cal Both", "3.5", "7195550104"],
    [U.dee, "Dee Four", "4.0", "7195550105"],
    [U.eve, "Eve Three", "3.0", "7195550106"],
    [U.newbie, "Nina New", "3.0", "7195550107"],
    [U.nosy, "Nate Nosy", "3.0", "7195550108"],
  ];
  for (const [id, name, skill, phone] of people) {
    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [
      id,
      `${id}@example.com`,
      JSON.stringify({ full_name: name, phone }),
    ]);
    await db.query(`update public.profiles set skill_level = $2 where id = $1`, [id, skill]);
  }
  for (const m of EARLIER) await db.exec(m);
  await db.query(`insert into public.app_owners (user_id) values ($1)`, [U.colten]);
  club = (await db.query<{ id: string }>(`select id from public.groups where slug = 'ballers'`)).rows[0].id;
  code = (await db.query<{ invite_code: string }>(`select invite_code from public.groups where id = $1`, [club])).rows[0]
    .invite_code;
  sq30 = (await db.query<{ id: string }>(`select id from public.squads where slug = '30-35'`)).rows[0].id;
  sq40 = (await db.query<{ id: string }>(`select id from public.squads where slug = '35-40'`)).rows[0].id;
  // Before 007 the original six are all club members (005 added everyone).
  await db.query(`delete from public.group_members where user_id in ($1, $2)`, [U.newbie, U.nosy]);
  await db.query(`update public.group_members set role = 'admin' where user_id = $1`, [U.bo]);
  const squadOf: [string, string][] = [
    [U.colten, sq30],
    [U.colten, sq40],
    [U.amy, sq30],
    [U.eve, sq30],
    [U.cal, sq30],
    [U.cal, sq40],
    [U.bo, sq40],
    [U.dee, sq40],
  ];
  for (const [u, s] of squadOf)
    await db.query(
      `insert into public.squad_members (squad_id, user_id, status) values ($1, $2, 'approved') on conflict (squad_id, user_id) do update set status = 'approved'`,
      [s, u],
    );
  const d = await db.query<{ t: string; y: string }>(
    `select ((now() at time zone 'America/Denver')::date + 1)::text as t, ((now() at time zone 'America/Denver')::date - 1)::text as y`,
  );
  tomorrow = d.rows[0].t;
  yesterday = d.rows[0].y;
  // Existing activity that must survive 007.
  await as(U.amy);
  await db.query(`insert into public.day_rsvps (group_id, squad_id, play_date, user_id, status) values ($1, $2, $3, $4, 'in')`, [
    club,
    sq30,
    tomorrow,
    U.amy,
  ]);
  await db.query(`insert into public.messages (group_id, squad_id, room, user_id, body) values ($1, null, 'general', $2, 'hi all')`, [
    club,
    U.amy,
  ]);
  await as(null);
  await db.query(`insert into public.day_rsvps (group_id, squad_id, play_date, user_id, status) values ($1, $2, $3, $4, 'in')`, [
    club,
    sq30,
    yesterday,
    U.eve,
  ]);
  const before = await db.query(`select count(*)::int as n from public.group_members`);
  expect(before.rows[0]).toEqual({ n: 6 });

  await db.exec(M007);
  await db.exec(M007); // safe to run twice
});

describe("migration 007: keeps what's there", () => {
  it("runs a third time and keeps all six members approved, with their roles", async () => {
    await db.exec(M007);
    const r = await db.query<{ user_id: string; status: string; role: string }>(
      `select user_id, status, role from public.group_members order by user_id`,
    );
    expect(r.rows).toHaveLength(6);
    expect(r.rows.every((x) => x.status === "approved")).toBe(true);
    expect(r.rows.find((x) => x.user_id === U.bo)?.role).toBe("admin");
    expect(r.rows.find((x) => x.user_id === U.colten)?.role).toBe("admin");
  });

  it("sends live updates for approvals and messages", async () => {
    const r = await db.query<{ tablename: string }>(`select tablename from pg_publication_tables`);
    const names = r.rows.map((x) => x.tablename);
    for (const t of ["group_members", "dm_messages", "dm_reads", "nudges"]) expect(names).toContain(t);
  });

  it("keeps sign-ups, chat, squads and About", async () => {
    expect((await db.query(`select * from public.day_rsvps`)).rows).toHaveLength(2);
    expect((await db.query(`select * from public.messages`)).rows).toHaveLength(1);
    expect((await db.query(`select * from public.squad_members where status = 'approved'`)).rows).toHaveLength(8);
    expect((await db.query(`select * from public.club_about`)).rows).toHaveLength(1);
  });

  it("current members keep using the app as before", async () => {
    expect(await count(U.amy, `select * from public.messages`)).toBe(1);
    expect(await count(U.amy, `select * from public.day_rsvps`)).toBe(2);
    expect(await count(U.amy, `select * from public.group_members`)).toBe(6);
    expect(await count(U.amy, `select * from public.club_about`)).toBe(1);
  });
});

describe("new members wait for an admin", () => {
  it("the invite code adds someone as waiting", async () => {
    const r = await rpc(U.newbie, `public.join_group($1) as g`, [code.toLowerCase()]);
    expect(r[0].g).toBe(club);
    const row = await db.query<{ status: string }>(`select status from public.group_members where user_id = $1`, [U.newbie]);
    expect(row.rows[0].status).toBe("pending");
    // They can pick their squad while they wait.
    await rpc(U.newbie, `public.request_squad($1)`, [sq30]);
  });

  it("someone waiting sees only their own row, the club name and the squads", async () => {
    expect(await q(U.newbie, `select user_id, status from public.group_members`)).toEqual([
      { user_id: U.newbie, status: "pending" },
    ]);
    expect(await count(U.newbie, `select * from public.groups`)).toBe(1);
    expect(await count(U.newbie, `select * from public.squads`)).toBe(2);
    expect(await q(U.newbie, `select user_id from public.squad_members`)).toEqual([{ user_id: U.newbie }]);
  });

  it("someone waiting can't read or post chat, pins, sign-ups, About, nudges or other profiles", async () => {
    expect(await count(U.newbie, `select * from public.messages`)).toBe(0);
    expect(await count(U.newbie, `select * from public.message_pins`)).toBe(0);
    expect(await count(U.newbie, `select * from public.message_reactions`)).toBe(0);
    expect(await count(U.newbie, `select * from public.day_rsvps`)).toBe(0);
    expect(await count(U.newbie, `select * from public.combined_days`)).toBe(0);
    expect(await count(U.newbie, `select * from public.club_about`)).toBe(0);
    expect(await count(U.newbie, `select * from public.nudges`)).toBe(0);
    expect(await count(U.newbie, `select * from public.sessions`)).toBe(0);
    expect(await count(U.newbie, `select * from public.signups`)).toBe(0);
    expect(await q(U.newbie, `select id from public.profiles`)).toEqual([{ id: U.newbie }]);
    expect(await rpc(U.newbie, `public.club_owner_ids($1)`, [club])).toEqual([]);
    expect(await rpc(U.newbie, `* from public.club_phones($1)`, [club])).toEqual([]);
    await expect(
      q(U.newbie, `insert into public.messages (group_id, squad_id, room, user_id, body) values ($1, null, 'general', $2, 'sneaky')`, [
        club,
        U.newbie,
      ]),
    ).rejects.toThrow(/row-level security/);
    await expect(
      q(U.newbie, `insert into public.day_rsvps (group_id, squad_id, play_date, user_id, status) values ($1, $2, $3, $4, 'in')`, [
        club,
        sq30,
        tomorrow,
        U.newbie,
      ]),
    ).rejects.toThrow(/row-level security|approve/);
    await expect(rpc(U.newbie, `public.start_dm($1)`, [U.amy])).rejects.toThrow(/can't message/);
    await expect(rpc(U.newbie, `public.nudge($1, $2::date, $3, $4)`, [club, tomorrow, U.eve, sq30])).rejects.toThrow(
      /Only club members/,
    );
    await expect(rpc(U.newbie, `public.reset_invite_code($1)`, [club])).rejects.toThrow(/Only an admin/);
  });

  it("members don't see someone waiting; admins do, with their squad pick", async () => {
    expect(await count(U.amy, `select * from public.group_members where user_id = $1`, [U.newbie])).toBe(0);
    expect(await count(U.amy, `select id from public.profiles where id = $1`, [U.newbie])).toBe(0);
    expect(await count(U.amy, `select * from public.squad_members where user_id = $1`, [U.newbie])).toBe(0);
    expect(await count(U.bo, `select * from public.group_members where user_id = $1 and status = 'pending'`, [U.newbie])).toBe(1);
    expect(await count(U.bo, `select id from public.profiles where id = $1`, [U.newbie])).toBe(1);
    expect(await count(U.bo, `select * from public.squad_members where user_id = $1 and status = 'pending'`, [U.newbie])).toBe(1);
  });

  it("someone waiting can't approve themselves or change their own row", async () => {
    await expect(rpc(U.newbie, `public.approve_member($1, $2)`, [club, U.newbie])).rejects.toThrow(/Only an admin/);
    await signedIn(U.newbie, async () => {
      await db.query(`update public.group_members set status = 'approved' where user_id = $1`, [U.newbie]).catch(() => null);
      await db.query(`insert into public.group_members (group_id, user_id, status) values ($1, $2, 'approved')`, [club, U.nosy]).catch(() => null);
    });
    expect((await db.query<{ status: string }>(`select status from public.group_members where user_id = $1`, [U.newbie])).rows[0].status).toBe(
      "pending",
    );
    expect((await db.query(`select * from public.group_members where user_id = $1`, [U.nosy])).rows).toHaveLength(0);
  });

  it("joining again with the code doesn't skip the wait or change a member", async () => {
    await rpc(U.newbie, `public.join_group($1)`, [code]);
    await rpc(U.amy, `public.join_group($1)`, [code]);
    expect((await db.query<{ status: string }>(`select status from public.group_members where user_id = $1`, [U.newbie])).rows[0].status).toBe(
      "pending",
    );
    expect((await db.query<{ status: string }>(`select status from public.group_members where user_id = $1`, [U.amy])).rows[0].status).toBe(
      "approved",
    );
  });

  it("a plain member can't approve or turn anyone down, and a waiting person can't be made admin", async () => {
    await expect(rpc(U.amy, `public.approve_member($1, $2)`, [club, U.newbie])).rejects.toThrow(/Only an admin/);
    await expect(rpc(U.amy, `public.decline_member($1, $2)`, [club, U.newbie])).rejects.toThrow(/Only an admin/);
    await expect(rpc(U.bo, `public.set_role($1, $2, 'admin')`, [club, U.newbie])).rejects.toThrow(/isn't in the club/);
  });

  it("an admin approves with one tap: into the club and the squad they picked", async () => {
    await rpc(U.bo, `public.approve_member($1, $2)`, [club, U.newbie]);
    await rpc(U.colten, `public.approve_member($1, $2)`, [club, U.newbie]); // second tap is harmless
    const gm = await db.query<{ status: string; approved_by: string }>(
      `select status, approved_by from public.group_members where user_id = $1`,
      [U.newbie],
    );
    expect(gm.rows[0]).toEqual({ status: "approved", approved_by: U.bo });
    expect(
      (await db.query<{ status: string }>(`select status from public.squad_members where user_id = $1`, [U.newbie])).rows,
    ).toEqual([{ status: "approved" }]);
    expect(await count(U.newbie, `select * from public.messages`)).toBe(1);
    expect(await count(U.amy, `select id from public.profiles where id = $1`, [U.newbie])).toBe(1);
  });

  it("an admin can turn someone down, which takes them out completely", async () => {
    await rpc(U.nosy, `public.join_group($1)`, [code]);
    await rpc(U.nosy, `public.request_squad($1)`, [sq30]);
    await rpc(U.colten, `public.decline_member($1, $2)`, [club, U.nosy]);
    expect((await db.query(`select * from public.group_members where user_id = $1`, [U.nosy])).rows).toHaveLength(0);
    expect((await db.query(`select * from public.squad_members where user_id = $1`, [U.nosy])).rows).toHaveLength(0);
    // Turning down someone who's already approved isn't possible (use Remove from club).
    await expect(rpc(U.colten, `public.decline_member($1, $2)`, [club, U.amy])).rejects.toThrow(/isn't waiting/);
  });

  it("someone waiting can't delete their own row to rejoin and alert the admins again", async () => {
    await rpc(U.nosy, `public.join_group($1)`, [code]);
    await q(U.nosy, `delete from public.group_members where user_id = $1`, [U.nosy]);
    expect((await db.query(`select * from public.group_members where user_id = $1`, [U.nosy])).rows).toHaveLength(1);
    // Approved members can still leave, and admins can still turn people down.
    await rpc(U.colten, `public.decline_member($1, $2)`, [club, U.nosy]);
    expect((await db.query(`select * from public.group_members where user_id = $1`, [U.nosy])).rows).toHaveLength(0);
  });

  it("an approved member can still leave the club", async () => {
    await rpc(U.nosy, `public.join_group($1)`, [code]);
    await rpc(U.colten, `public.approve_member($1, $2)`, [club, U.nosy]);
    await q(U.nosy, `delete from public.group_members where user_id = $1`, [U.nosy]);
    expect((await db.query(`select * from public.group_members where user_id = $1`, [U.nosy])).rows).toHaveLength(0);
  });

  it("someone removed has to wait for approval again", async () => {
    await rpc(U.nosy, `public.join_group($1)`, [code]);
    await rpc(U.colten, `public.approve_member($1, $2)`, [club, U.nosy]);
    await rpc(U.colten, `public.remove_member($1, $2)`, [club, U.nosy]);
    await rpc(U.nosy, `public.join_group($1)`, [code]);
    expect((await db.query<{ status: string }>(`select status from public.group_members where user_id = $1`, [U.nosy])).rows[0].status).toBe(
      "pending",
    );
    expect(await count(U.nosy, `select * from public.messages`)).toBe(0);
    await rpc(U.colten, `public.decline_member($1, $2)`, [club, U.nosy]);
  });

  it("owner protections and New invite code still work", async () => {
    await expect(rpc(U.bo, `public.remove_member($1, $2)`, [club, U.colten])).rejects.toThrow(/owner/);
    await expect(rpc(U.bo, `public.set_role($1, $2, 'member')`, [club, U.colten])).rejects.toThrow(/owner/);
    const r = await rpc(U.bo, `public.reset_invite_code($1) as c`, [club]);
    code = r[0].c as string;
    expect(code).toMatch(/^[A-Z0-9]{4,12}$/);
  });
});

describe("phone numbers: admins only", () => {
  it("a member can't read anyone's phone column, even their own, by selecting it", async () => {
    await expect(q(U.amy, `select phone from public.profiles`)).rejects.toThrow(/permission denied/);
    await expect(q(U.amy, `select * from public.profiles`)).rejects.toThrow(/permission denied/);
    await expect(q(U.amy, `select id from public.profiles where phone like '719%'`)).rejects.toThrow(/permission denied/);
    await expect(q(U.amy, `select to_jsonb(p) from public.profiles p`)).rejects.toThrow(/permission denied/);
  });

  it("a member still reads everyone's name, photo, skill and bio", async () => {
    const r = await q<{ n: number }>(U.amy, `select count(*)::int as n from (select id, full_name, avatar_url, skill_level, bio from public.profiles) x`);
    expect(r[0].n).toBe(7); // six originals plus the newly approved member
  });

  it("everyone reads and edits their own number", async () => {
    expect((await rpc(U.amy, `public.my_phone() as p`))[0].p).toBe("7195550102");
    await q(U.amy, `update public.profiles set phone = '7195559999' where id = $1`, [U.amy]);
    expect((await rpc(U.amy, `public.my_phone() as p`))[0].p).toBe("7195559999");
    // Editing someone else's number does nothing.
    await q(U.amy, `update public.profiles set phone = '1' where id = $1`, [U.cal]);
    expect((await db.query<{ phone: string }>(`select phone from public.profiles where id = $1`, [U.cal])).rows[0].phone).toBe("7195550104");
  });

  it("only admins get the club's numbers", async () => {
    expect(await rpc(U.amy, `* from public.club_phones($1)`, [club])).toEqual([]);
    const bo = await rpc(U.bo, `* from public.club_phones($1)`, [club]);
    expect(bo.length).toBe(7);
    expect(bo.find((r) => r.user_id === U.cal)?.phone).toBe("7195550104");
    const owner = await rpc(U.colten, `* from public.club_phones($1)`, [club]);
    expect(owner.length).toBe(7);
  });

  it("a signed-out visitor gets nothing", async () => {
    await as(null);
    await db.exec(`set role anon`);
    try {
      await expect(db.query(`select * from public.profiles`)).rejects.toThrow(/permission denied/);
      await expect(db.query(`select public.club_phones($1)`, [club])).rejects.toThrow(/permission denied/);
      await expect(db.query(`select public.my_phone()`)).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec(`reset role`);
    }
  });
});

describe("nudges", () => {
  it("any approved member can nudge a squad member who hasn't signed up", async () => {
    const r = await rpc(U.amy, `public.nudge($1, $2::date, $3, $4) as id`, [club, tomorrow, U.eve, sq30]);
    expect(Number(r[0].id)).toBeGreaterThan(0);
    const row = await db.query(`select sent_by, squad_id from public.nudges where target = $1`, [U.eve]);
    expect(row.rows[0]).toEqual({ sent_by: U.amy, squad_id: sq30 });
  });

  it("each person gets one nudge per date, from anyone", async () => {
    await expect(rpc(U.cal, `public.nudge($1, $2::date, $3, $4)`, [club, tomorrow, U.eve, sq30])).rejects.toThrow(
      /already got a nudge/,
    );
    await expect(rpc(U.amy, `public.nudge($1, $2::date, $3, $4)`, [club, tomorrow, U.eve, sq30])).rejects.toThrow(
      /already got a nudge/,
    );
    expect((await db.query(`select * from public.nudges where target = $1`, [U.eve])).rows).toHaveLength(1);
  });

  it("can't nudge someone already in, yourself, someone off that list, or a locked day", async () => {
    await expect(rpc(U.eve, `public.nudge($1, $2::date, $3, $4)`, [club, tomorrow, U.amy, sq30])).rejects.toThrow(/already in/);
    await expect(rpc(U.amy, `public.nudge($1, $2::date, $3, $4)`, [club, tomorrow, U.amy, sq30])).rejects.toThrow(/yourself/);
    await expect(rpc(U.amy, `public.nudge($1, $2::date, $3, $4)`, [club, tomorrow, U.dee, sq30])).rejects.toThrow(/isn't on that list/);
    await expect(rpc(U.amy, `public.nudge($1, $2::date, $3, $4)`, [club, yesterday, U.cal, sq30])).rejects.toThrow(/closed/);
  });

  it("on a combined day, either squad's members can be nudged", async () => {
    const d = await db.query<{ d: string }>(`select ((now() at time zone 'America/Denver')::date + 2)::text as d`);
    await rpc(U.colten, `public.combine_day($1, $2::date)`, [club, d.rows[0].d]);
    await rpc(U.amy, `public.nudge($1, $2::date, $3, $4)`, [club, d.rows[0].d, U.dee, sq30]);
    expect((await db.query(`select * from public.nudges where target = $1`, [U.dee])).rows).toHaveLength(1);
  });

  it("nudges only reach the next two weeks, the dates the Week screen nudges for", async () => {
    const far = await db.query<{ a: string; b: string; c: string; ok: string }>(
      `select ((now() at time zone 'America/Denver')::date + 14)::text as a,
              ((now() at time zone 'America/Denver')::date + 400)::text as b,
              ((now() at time zone 'America/Denver')::date + 3000)::text as c,
              ((now() at time zone 'America/Denver')::date + 13)::text as ok`,
    );
    const { a, b, c, ok } = far.rows[0];
    for (const d of [a, b, c])
      await expect(rpc(U.amy, `public.nudge($1, $2::date, $3, $4)`, [club, d, U.cal, sq30])).rejects.toThrow(/two weeks/);
    expect((await db.query(`select * from public.nudges where play_date in ($1::date, $2::date, $3::date)`, [a, b, c])).rows).toHaveLength(0);
    // The last day of the window still works.
    await rpc(U.amy, `public.nudge($1, $2::date, $3, $4)`, [club, ok, U.cal, sq30]);
  });

  it("one person can send at most 20 nudges a day", async () => {
    // Fill Cal's count to the limit directly (as the database owner), then one more is refused.
    await as(null);
    const already = await db.query<{ n: number }>(
      `select count(*)::int as n from public.nudges where sent_by = $1
         and (sent_at at time zone 'America/Denver')::date = (now() at time zone 'America/Denver')::date`,
      [U.cal],
    );
    for (let i = already.rows[0].n; i < 20; i++)
      await db.query(
        `insert into public.nudges (group_id, play_date, target, squad_id, sent_by) values ($1, '2001-01-01'::date + $2::int, $3, $4, $3)`,
        [club, i, U.cal, sq30],
      );
    await expect(rpc(U.cal, `public.nudge($1, $2::date, $3, $4)`, [club, tomorrow, U.colten, sq30])).rejects.toThrow(/20 nudges/);
    await db.query(`delete from public.nudges where play_date < '2002-01-01'`);
    await rpc(U.cal, `public.nudge($1, $2::date, $3, $4)`, [club, tomorrow, U.colten, sq30]);
  });

  it("nobody can write the nudges table directly", async () => {
    await expect(
      q(U.colten, `insert into public.nudges (group_id, play_date, target, sent_by) values ($1, $2::date, $3, $4)`, [
        club,
        tomorrow,
        U.cal,
        U.colten,
      ]),
    ).rejects.toThrow(/permission denied/);
    await expect(q(U.amy, `delete from public.nudges`)).rejects.toThrow(/permission denied/);
  });
});

describe("private 1 on 1 messages", () => {
  let t: string;
  it("approved members start a conversation, and it's the same one either way round", async () => {
    t = (await rpc(U.amy, `public.start_dm($1) as t`, [U.cal]))[0].t as string;
    const again = (await rpc(U.cal, `public.start_dm($1) as t`, [U.amy]))[0].t;
    expect(again).toBe(t);
    await expect(rpc(U.amy, `public.start_dm($1)`, [U.amy])).rejects.toThrow(/can't message/);
    await expect(rpc(U.amy, `public.start_dm($1)`, [U.nosy])).rejects.toThrow(/can't message/);
  });

  it("only the two people can read it: not other members, admins or the app owner", async () => {
    await q(U.amy, `insert into public.dm_messages (thread_id, sender, body) values ($1, $2, 'just us')`, [t, U.amy]);
    expect(await count(U.cal, `select * from public.dm_messages where thread_id = $1`, [t])).toBe(1);
    expect(await count(U.amy, `select * from public.dm_messages where thread_id = $1`, [t])).toBe(1);
    for (const u of [U.eve, U.bo, U.colten, U.newbie]) {
      expect(await count(u, `select * from public.dm_messages`)).toBe(0);
      expect(await count(u, `select * from public.dm_threads`)).toBe(0);
      expect(await count(u, `select * from public.dm_reads`)).toBe(0);
      expect(await rpc(u, `* from public.my_dm_threads()`)).toEqual([]);
    }
    await expect(rpc(U.colten, `public.mark_dm_read($1)`, [t])).rejects.toThrow(/not found/);
  });

  it("nobody can post into someone else's conversation or as someone else", async () => {
    await expect(
      q(U.eve, `insert into public.dm_messages (thread_id, sender, body) values ($1, $2, 'butting in')`, [t, U.eve]),
    ).rejects.toThrow(/row-level security/);
    await expect(
      q(U.cal, `insert into public.dm_messages (thread_id, sender, body) values ($1, $2, 'fake')`, [t, U.amy]),
    ).rejects.toThrow(/row-level security/);
    await expect(q(U.cal, `update public.dm_messages set body = 'edited'`)).rejects.toThrow(/permission denied/);
    await expect(q(U.cal, `delete from public.dm_messages`)).rejects.toThrow(/permission denied/);
    await expect(q(U.cal, `insert into public.dm_threads (user_a, user_b) values ($1, $2)`, [U.bo, U.dee])).rejects.toThrow(
      /permission denied/,
    );
  });

  it("the server sets the time", async () => {
    await q(U.cal, `insert into public.dm_messages (thread_id, sender, body, created_at) values ($1, $2, 'from the future', '2099-01-01')`, [
      t,
      U.cal,
    ]).catch((e) => {
      // created_at isn't even writable by the app; either way the time can't be set by the phone.
      expect(String(e)).toMatch(/permission denied/);
    });
    const r = await db.query<{ y: number }>(`select max(extract(year from created_at))::int as y from public.dm_messages`);
    expect(r.rows[0].y).toBeLessThan(2099);
  });

  it("unread, Seen and the list", async () => {
    await q(U.cal, `insert into public.dm_messages (thread_id, sender, body) values ($1, $2, 'got it')`, [t, U.cal]);
    let amy = await rpc(U.amy, `* from public.my_dm_threads()`);
    expect(amy).toHaveLength(1);
    expect(amy[0]).toMatchObject({ other_id: U.cal, last_body: "got it", unread: true, can_reply: true });
    await rpc(U.amy, `public.mark_dm_read($1)`, [t]);
    amy = await rpc(U.amy, `* from public.my_dm_threads()`);
    expect(amy[0].unread).toBe(false);
    // Cal sees that Amy read it.
    const cal = await rpc(U.cal, `* from public.my_dm_threads()`);
    expect(new Date(cal[0].other_read_at as string).getTime()).toBeGreaterThanOrEqual(
      new Date(cal[0].last_at as string).getTime(),
    );
    // Nobody can fake a read.
    await expect(q(U.amy, `update public.dm_reads set last_read_at = now()`)).rejects.toThrow(/permission denied/);
  });

  it("mute is private to the person who muted", async () => {
    await rpc(U.amy, `public.set_dm_muted($1, true)`, [t]);
    expect((await rpc(U.amy, `* from public.my_dm_threads()`))[0].muted).toBe(true);
    expect((await rpc(U.cal, `* from public.my_dm_threads()`))[0].muted).toBe(false);
    expect(await count(U.cal, `select * from public.dm_mutes`)).toBe(0);
    await rpc(U.amy, `public.set_dm_muted($1, false)`, [t]);
    expect((await rpc(U.amy, `* from public.my_dm_threads()`))[0].muted).toBe(false);
  });

  it("block stops messages both ways, and only the blocker knows", async () => {
    await rpc(U.amy, `public.set_block($1, true)`, [U.cal]);
    await expect(
      q(U.cal, `insert into public.dm_messages (thread_id, sender, body) values ($1, $2, 'hello?')`, [t, U.cal]),
    ).rejects.toThrow(/row-level security/);
    await expect(
      q(U.amy, `insert into public.dm_messages (thread_id, sender, body) values ($1, $2, 'hi')`, [t, U.amy]),
    ).rejects.toThrow(/row-level security/);
    expect(await count(U.cal, `select * from public.dm_blocks`)).toBe(0);
    expect((await rpc(U.amy, `* from public.my_dm_threads()`))[0]).toMatchObject({ blocked: true, can_reply: false });
    expect((await rpc(U.cal, `* from public.my_dm_threads()`))[0]).toMatchObject({ blocked: false, can_reply: false });
    // The old conversation still opens for both.
    expect((await rpc(U.cal, `public.start_dm($1) as t`, [U.amy]))[0].t).toBe(t);
    await rpc(U.amy, `public.set_block($1, false)`, [U.cal]);
    await q(U.cal, `insert into public.dm_messages (thread_id, sender, body) values ($1, $2, 'back')`, [t, U.cal]);
  });

  it("someone removed from the club can't send any more", async () => {
    const t2 = (await rpc(U.eve, `public.start_dm($1) as t`, [U.dee]))[0].t as string;
    await q(U.eve, `insert into public.dm_messages (thread_id, sender, body) values ($1, $2, 'hey')`, [t2, U.eve]);
    await rpc(U.colten, `public.remove_member($1, $2)`, [club, U.eve]);
    await expect(
      q(U.eve, `insert into public.dm_messages (thread_id, sender, body) values ($1, $2, 'still here')`, [t2, U.eve]),
    ).rejects.toThrow(/row-level security/);
    await expect(
      q(U.dee, `insert into public.dm_messages (thread_id, sender, body) values ($1, $2, 'you there')`, [t2, U.dee]),
    ).rejects.toThrow(/row-level security/);
    // Put Eve back for the rest of the tests.
    await rpc(U.eve, `public.join_group($1)`, [code]);
    await rpc(U.colten, `public.approve_member($1, $2)`, [club, U.eve]);
  });

  it("photos are private to the two people", async () => {
    const good = `${t}/${U.amy}/p1.jpg`;
    await q(U.amy, `insert into storage.objects (bucket_id, name) values ('dm', $1)`, [good]);
    await q(U.amy, `insert into public.dm_messages (thread_id, sender, image_path) values ($1, $2, $3)`, [t, U.amy, good]);
    expect(await count(U.cal, `select * from storage.objects where bucket_id = 'dm'`)).toBe(1);
    expect(await count(U.amy, `select * from storage.objects where bucket_id = 'dm'`)).toBe(1);
    for (const u of [U.eve, U.bo, U.colten]) expect(await count(u, `select * from storage.objects where bucket_id = 'dm'`)).toBe(0);
    // Uploading into someone else's conversation, or as someone else, is refused.
    await expect(q(U.eve, `insert into storage.objects (bucket_id, name) values ('dm', $1)`, [`${t}/${U.eve}/x.jpg`])).rejects.toThrow(
      /row-level security/,
    );
    await expect(q(U.cal, `insert into storage.objects (bucket_id, name) values ('dm', $1)`, [`${t}/${U.amy}/x.jpg`])).rejects.toThrow(
      /row-level security/,
    );
    // A message can't point at a photo from another conversation.
    await expect(
      q(U.cal, `insert into public.dm_messages (thread_id, sender, image_path) values ($1, $2, $3)`, [t, U.cal, `other/${U.cal}/x.jpg`]),
    ).rejects.toThrow(/doesn't belong/);
    // A path that climbs out of the folder with ".." is refused too.
    await expect(
      q(U.cal, `insert into public.dm_messages (thread_id, sender, image_path) values ($1, $2, $3)`, [t, U.cal, `${t}/${U.cal}/../../other/x.jpg`]),
    ).rejects.toThrow(/doesn't belong/);
    const bucket = await db.query<{ public: boolean }>(`select public from storage.buckets where id = 'dm'`);
    expect(bucket.rows[0].public).toBe(false);
  });

  it("a signed-out visitor can't read anything", async () => {
    await as(null);
    await db.exec(`set role anon`);
    try {
      await expect(db.query(`select * from public.dm_messages`)).rejects.toThrow(/permission denied/);
      await expect(db.query(`select * from public.dm_threads`)).rejects.toThrow(/permission denied/);
      await expect(db.query(`select public.start_dm($1)`, [U.amy])).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec(`reset role`);
    }
  });
});
