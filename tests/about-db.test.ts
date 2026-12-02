// Runs the schema, migrations 002 to 005, then 006 (pins and the About page) twice in PGlite, and checks the About page.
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
].map((f) => read(`supabase/migrations/${f}`));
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
  colten: "00000000-0000-0000-0000-000000000001", // app owner (admin)
  amy: "00000000-0000-0000-0000-000000000002", // member
  bo: "00000000-0000-0000-0000-000000000003", // made a club admin below
  out: "00000000-0000-0000-0000-000000000009", // signed in but not in the club
};

let db: PGlite;
let club: string;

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
  }
}
const readAbout = (user: string) =>
  signedIn(user, async () => {
    const r = await db.query<{ body: string }>(`select body from public.club_about where group_id = $1`, [club]);
    return r.rows[0]?.body ?? null;
  });
const save = (user: string, body: string) =>
  signedIn(user, () => db.query(`select public.set_club_about($1, $2)`, [club, body]));

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  await db.exec(SCHEMA);
  for (const [id, name] of [
    [U.colten, "Colten May"],
    [U.amy, "Amy Three"],
    [U.bo, "Bo Four"],
  ]) {
    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [
      id,
      `${id}@example.com`,
      JSON.stringify({ full_name: name }),
    ]);
    await db.query(`update public.profiles set skill_level = '3.5' where id = $1`, [id]);
  }
  for (const m of EARLIER) await db.exec(m);
  await db.query(`insert into public.app_owners (user_id) values ($1)`, [U.colten]);
  club = (await db.query<{ id: string }>(`select id from public.groups where slug = 'ballers'`)).rows[0].id;
  await db.query(`update public.group_members set role = 'admin' where user_id = $1`, [U.bo]);
  // Someone signed up for the app but not in this club.
  await db.query(`insert into auth.users (id, email) values ($1, 'out@example.com')`, [U.out]);
  await db.query(`delete from public.group_members where user_id = $1`, [U.out]);

  await db.exec(M006);
  await db.exec(M006); // safe to run twice
});

describe("migration 006: About page", () => {
  it("starts with the first draft for RYVL RIVALS", async () => {
    const body = await readAbout(U.amy);
    expect(body).toContain("RYVL RIVALS");
    expect(body).toContain("A skill based, competitive and fun morning group that tracks games and emphasizes consistency and improvement.");
    expect(body).toContain("Court Reserve sign up required before 7 am.");
    expect(body).toContain("No point is worth community, keep attitudes competitive and kind.");
    expect(body).toContain("Springs East Pickleball");
    expect(body).not.toMatch(/https?:\/\//); // no placeholder link
  });

  it("every club member can read it", async () => {
    expect(await readAbout(U.colten)).toBeTruthy();
    expect(await readAbout(U.amy)).toBeTruthy();
    expect(await readAbout(U.bo)).toBeTruthy();
  });

  it("someone outside the club can't read it", async () => {
    expect(await readAbout(U.out)).toBeNull();
  });

  it("an admin's edit shows for everyone", async () => {
    await save(U.bo, "## About\nNew words https://ryvl.example/club");
    expect(await readAbout(U.amy)).toBe("## About\nNew words https://ryvl.example/club");
    const r = await db.query<{ updated_by: string }>(`select updated_by from public.club_about where group_id = $1`, [club]);
    expect(r.rows[0].updated_by).toBe(U.bo);
    await save(U.colten, "Back to Colten's text");
    expect(await readAbout(U.amy)).toBe("Back to Colten's text");
  });

  it("rerunning the migration keeps an admin's edits", async () => {
    await save(U.colten, "Edited by an admin");
    await db.exec(M006);
    expect(await readAbout(U.amy)).toBe("Edited by an admin");
  });

  it("a member can't edit it with the function", async () => {
    await expect(save(U.amy, "hacked")).rejects.toThrow(/Only an admin can edit/);
    expect(await readAbout(U.amy)).toBe("Edited by an admin");
  });

  it("a member can't edit it by writing the table", async () => {
    await expect(
      signedIn(U.amy, () => db.query(`update public.club_about set body = 'hacked' where group_id = $1`, [club])),
    ).rejects.toThrow(/permission denied/);
    await expect(
      signedIn(U.amy, () => db.query(`delete from public.club_about where group_id = $1`, [club])),
    ).rejects.toThrow(/permission denied/);
    expect(await readAbout(U.colten)).toBe("Edited by an admin");
  });

  it("an admin of the club only edits their own club", async () => {
    await expect(
      signedIn(U.bo, () => db.query(`select public.set_club_about(gen_random_uuid(), 'x')`)),
    ).rejects.toThrow(/Only an admin can edit/);
  });

  it("refuses empty or very long text", async () => {
    await expect(save(U.colten, "   ")).rejects.toThrow(/About can't be empty/);
    await expect(save(U.colten, "x".repeat(10001))).rejects.toThrow(/too long/);
  });

  it("a signed-out visitor can't read or edit", async () => {
    await as(null);
    await db.exec(`set role anon`);
    try {
      await expect(db.query(`select * from public.club_about`)).rejects.toThrow(/permission denied/);
      await expect(db.query(`select public.set_club_about($1, 'x')`, [club])).rejects.toThrow();
    } finally {
      await db.exec(`reset role`);
    }
  });

  it("edits are in the live updates feed", async () => {
    const r = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'club_about'`,
    );
    expect(r.rows[0].n).toBe(1);
  });
});
