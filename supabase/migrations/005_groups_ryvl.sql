-- RYVL RIVALS: one club with two squads (3.0 – 3.5 and 3.5 – 4.0), admins, guests and combined days.
-- Paste this whole file into Supabase > SQL Editor and run it. It is safe to run more than once.
-- Everyone already in the app joins the club. Existing courts and chat move into it, and nothing is deleted
-- except the two unused RYVL tables from the earlier draft of this change.

-- ---------- The club ----------
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  slug text unique,
  name text not null check (char_length(name) between 1 and 60),
  invite_code text unique,
  has_ryvl boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_user_idx on public.group_members (user_id);
alter table public.group_members add column if not exists role text not null default 'member';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'group_members_role_check') then
    alter table public.group_members add constraint group_members_role_check check (role in ('admin', 'member'));
  end if;
end $$;

-- The app owner (Colten). See the README for the one line that adds you.
create table if not exists public.app_owners (
  user_id uuid primary key references public.profiles(id) on delete cascade
);

-- Six letters/numbers that are easy to read out loud (no 0/O or 1/I/L).
create or replace function public.new_invite_code()
returns text language plpgsql volatile as $$
declare
  alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text;
begin
  loop
    code := '';
    for i in 1..6 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.groups where invite_code = code);
  end loop;
  return code;
end;
$$;
alter table public.groups alter column invite_code set default public.new_invite_code();
update public.groups set invite_code = public.new_invite_code() where invite_code is null;
alter table public.groups alter column invite_code set not null;

-- The club is the first group (slug 'ballers'), with everyone who already uses the app.
do $$
begin
  if not exists (select 1 from public.groups where slug = 'ballers') then
    insert into public.groups (slug, name, has_ryvl) values ('ballers', 'RYVL RIVALS', false);
    insert into public.group_members (group_id, user_id)
      select g.id, p.id from public.groups g cross join public.profiles p where g.slug = 'ballers'
      on conflict do nothing;
  end if;
end $$;
update public.groups set name = 'RYVL RIVALS', has_ryvl = false
  where slug = 'ballers' and (name <> 'RYVL RIVALS' or has_ryvl);

-- ---------- Squads ----------
create table if not exists public.squads (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  slug text not null check (slug in ('30-35', '35-40')),
  name text not null,
  fits text[] not null,
  sort int not null default 0,
  unique (group_id, slug)
);

create table if not exists public.squad_members (
  squad_id uuid not null references public.squads(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('approved', 'pending')),
  created_at timestamptz not null default now(),
  primary key (squad_id, user_id)
);
create index if not exists squad_members_user_idx on public.squad_members (user_id);

-- A row here means both squads share one list, one waitlist and one day chat on that date.
create table if not exists public.combined_days (
  group_id uuid not null references public.groups(id) on delete cascade,
  play_date date not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (group_id, play_date)
);

-- ---------- Helpers used by the access rules ----------
create or replace function public.ballers_group_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.groups where slug = 'ballers'
$$;

create or replace function public.is_member(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = g and user_id = auth.uid())
$$;

create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.app_owners where user_id = auth.uid())
$$;

create or replace function public.is_admin(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_owner() or exists (
    select 1 from public.group_members where group_id = g and user_id = auth.uid() and role = 'admin'
  )
$$;

-- Approved in this squad (a pending request doesn't count).
create or replace function public.in_squad(s uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.squad_members where squad_id = s and user_id = auth.uid() and status = 'approved')
$$;

create or replace function public.shares_group(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.group_members a
    join public.group_members b on b.group_id = a.group_id
    where a.user_id = auth.uid() and b.user_id = other
  )
$$;

create or replace function public.is_combined(g uuid, d date)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.combined_days where group_id = g and play_date = d)
$$;

-- Who can see a chat room: club-wide rooms are for every member; a squad's rooms are for that squad.
-- 3.5 – 4.0 members can also see 3.0 – 3.5 day chats, because they can join those days as guests.
create or replace function public.can_see_room(g uuid, s uuid, room text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_member(g) and (
    s is null
    or public.in_squad(s)
    or (
      room like 'day-%'
      and exists (select 1 from public.squads h where h.id = s and h.slug = '30-35')
      and exists (
        select 1 from public.squad_members m join public.squads f on f.id = m.squad_id
        where f.group_id = g and f.slug = '35-40' and m.user_id = auth.uid() and m.status = 'approved'
      )
    )
  )
$$;

-- ---------- Joining, squads and admins ----------
-- Join the club with its invite code. Returns the club's id.
create or replace function public.join_group(code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select id into gid from public.groups
    where invite_code = upper(regexp_replace(coalesce(code, ''), '[^A-Za-z0-9]', '', 'g'));
  if gid is null then raise exception 'That invite code didn''t work. Check it and try again.'; end if;
  insert into public.group_members (group_id, user_id) values (gid, auth.uid()) on conflict do nothing;
  return gid;
end;
$$;

-- Only the app owner can make a new group. The owner joins it as admin.
create or replace function public.create_group(group_name text, ryvl boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  if not public.is_owner() then raise exception 'Only the app owner can create groups'; end if;
  insert into public.groups (name, has_ryvl, created_by)
    values (trim(group_name), coalesce(ryvl, false), auth.uid())
    returning id into gid;
  insert into public.group_members (group_id, user_id, role) values (gid, auth.uid(), 'admin') on conflict do nothing;
  return gid;
end;
$$;

-- A member asks to join a squad. An admin approves it.
create or replace function public.request_squad(s uuid)
returns void language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  select group_id into gid from public.squads where id = s;
  if gid is null or not public.is_member(gid) then raise exception 'Join the club first'; end if;
  insert into public.squad_members (squad_id, user_id, status) values (s, auth.uid(), 'pending')
    on conflict do nothing;
end;
$$;

-- Admin only: put someone in a squad (approving any request), or take them out.
create or replace function public.set_squad(target uuid, s uuid, member boolean)
returns void language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  select group_id into gid from public.squads where id = s;
  if gid is null then raise exception 'That squad doesn''t exist'; end if;
  if not public.is_admin(gid) then raise exception 'Only an admin can change squads'; end if;
  if not exists (select 1 from public.group_members where group_id = gid and user_id = target) then
    raise exception 'That person isn''t in the club';
  end if;
  if member then
    insert into public.squad_members (squad_id, user_id, status) values (s, target, 'approved')
      on conflict (squad_id, user_id) do update set status = 'approved';
    -- Upcoming sign-ups that had no squad yet (combined days) now belong to this one.
    update public.day_rsvps set squad_id = s
      where group_id = gid and user_id = target and squad_id is null
        and play_date >= (now() at time zone 'America/Denver')::date;
  else
    delete from public.squad_members where squad_id = s and user_id = target;
  end if;
end;
$$;

-- Admin only: make someone an admin, or a regular member again.
create or replace function public.set_role(g uuid, target uuid, new_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(g) then raise exception 'Only an admin can make admins'; end if;
  if new_role not in ('admin', 'member') then raise exception 'Unknown role'; end if;
  update public.group_members set role = new_role where group_id = g and user_id = target;
  if not found then raise exception 'That person isn''t in the club'; end if;
end;
$$;

-- True until 5:00am Denver time on the play date.
create or replace function public.before_cutoff(d date)
returns boolean language sql stable as $$
  select (now() at time zone 'America/Denver') < (d + time '05:00')
$$;

-- Admin only, until 5:00am Denver on that date: both squads share one list that morning.
create or replace function public.combine_day(g uuid, d date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(g) then raise exception 'Only an admin can combine days'; end if;
  if not public.before_cutoff(d) then raise exception 'Too late: days can only be combined until 5:00am that morning'; end if;
  insert into public.combined_days (group_id, play_date, created_by) values (g, d, auth.uid()) on conflict do nothing;
end;
$$;

-- Admin only, until 5:00am Denver on that date. Everyone stays signed up, on their own squad's list, in the same order.
create or replace function public.uncombine_day(g uuid, d date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(g) then raise exception 'Only an admin can split days'; end if;
  if not public.before_cutoff(d) then raise exception 'Too late: days can only be split until 5:00am that morning'; end if;
  if exists (select 1 from public.day_rsvps where group_id = g and play_date = d and status = 'in' and squad_id is null) then
    raise exception 'Someone signed up for this day has no squad yet. Put them in a squad first, then split the day.';
  end if;
  delete from public.combined_days where group_id = g and play_date = d;
end;
$$;

grant execute on function public.join_group(text) to authenticated;
grant execute on function public.create_group(text, boolean) to authenticated;
grant execute on function public.request_squad(uuid) to authenticated;
grant execute on function public.set_squad(uuid, uuid, boolean) to authenticated;
grant execute on function public.set_role(uuid, uuid, text) to authenticated;
grant execute on function public.combine_day(uuid, date) to authenticated;
grant execute on function public.uncombine_day(uuid, date) to authenticated;

-- ---------- Access rules ----------
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.app_owners enable row level security;
alter table public.squads enable row level security;
alter table public.squad_members enable row level security;
alter table public.combined_days enable row level security;

drop policy if exists "groups read" on public.groups;
create policy "groups read" on public.groups for select to authenticated
  using (public.is_member(id) or public.is_owner());
drop policy if exists "groups update owner" on public.groups;
create policy "groups update owner" on public.groups for update to authenticated using (public.is_owner());

-- Roles change only through set_role, so there is no update rule on group_members.
drop policy if exists "group members read" on public.group_members;
create policy "group members read" on public.group_members for select to authenticated
  using (public.is_member(group_id) or public.is_owner());
drop policy if exists "group members leave" on public.group_members;
create policy "group members leave" on public.group_members for delete to authenticated
  using (auth.uid() = user_id or public.is_admin(group_id));

drop policy if exists "owners read own" on public.app_owners;
create policy "owners read own" on public.app_owners for select to authenticated using (auth.uid() = user_id);

drop policy if exists "squads read" on public.squads;
create policy "squads read" on public.squads for select to authenticated using (public.is_member(group_id));

-- Squad changes go through request_squad and set_squad only.
drop policy if exists "squad members read" on public.squad_members;
create policy "squad members read" on public.squad_members for select to authenticated
  using (exists (select 1 from public.squads s where s.id = squad_id and public.is_member(s.group_id)));

drop policy if exists "combined days read" on public.combined_days;
create policy "combined days read" on public.combined_days for select to authenticated using (public.is_member(group_id));

-- Profiles: only people who share the club can see each other.
drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated
  using (auth.uid() = id or public.shares_group(id) or public.is_owner());

-- ---------- Court In/Out: one list per squad, one sign-up per person per date ----------
alter table public.day_rsvps add column if not exists group_id uuid references public.groups(id) on delete cascade;
update public.day_rsvps set group_id = public.ballers_group_id() where group_id is null;
alter table public.day_rsvps alter column group_id set default public.ballers_group_id();
alter table public.day_rsvps alter column group_id set not null;
-- The key is (club, date, person), so nobody can be on both squads' lists for the same morning.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.day_rsvps'::regclass and contype = 'p'
      and pg_get_constraintdef(oid) like '%group_id%'
  ) then
    alter table public.day_rsvps drop constraint if exists day_rsvps_pkey;
    alter table public.day_rsvps add constraint day_rsvps_pkey primary key (group_id, play_date, user_id);
  end if;
end $$;
alter table public.day_rsvps add column if not exists squad_id uuid references public.squads(id) on delete set null;
alter table public.day_rsvps add column if not exists guest boolean not null default false;

-- Checks who may sign up on which list and sets the guest flag. The server's clock sets the
-- sign-up time (see rsvp_stamp). Runs as the person signing up; SQL Editor changes skip the checks.
create or replace function public.rsvp_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  mine uuid[];
  target public.squads%rowtype;
  combined boolean;
  host_squad uuid;
  from_squad uuid;
begin
  if auth.uid() is null then return new; end if;
  new.guest := false;
  if new.status <> 'in' then return new; end if;

  select coalesce(array_agg(s.id order by s.sort), '{}') into mine
    from public.squad_members m join public.squads s on s.id = m.squad_id
    where s.group_id = new.group_id and m.user_id = new.user_id and m.status = 'approved';
  if cardinality(mine) = 0 then
    raise exception 'An admin needs to approve your squad first';
  end if;

  combined := public.is_combined(new.group_id, new.play_date);
  -- An older screen that doesn't send a squad: use the person's own (first) squad.
  if new.squad_id is null then new.squad_id := mine[1]; end if;
  select * into target from public.squads where id = new.squad_id and group_id = new.group_id;
  if target.id is null then raise exception 'That squad isn''t in this club'; end if;

  if combined then
    -- One shared list: everyone is on it as themselves, never as a guest.
    if not (new.squad_id = any(mine)) then new.squad_id := mine[1]; end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'in' and old.squad_id is distinct from new.squad_id then
    raise exception 'You''re already signed up on the % list for that day. Tap Out first to switch.',
      (select name from public.squads where id = old.squad_id);
  end if;

  if new.squad_id = any(mine) then return new; end if;
  select id into host_squad from public.squads where group_id = new.group_id and slug = '30-35';
  select id into from_squad from public.squads where group_id = new.group_id and slug = '35-40';
  if new.squad_id = host_squad and from_squad = any(mine) then
    new.guest := true;
    return new;
  end if;
  raise exception 'That day is for % players', target.name;
end;
$$;
drop trigger if exists day_rsvps_check on public.day_rsvps;
create trigger day_rsvps_check before insert or update on public.day_rsvps
  for each row execute function public.rsvp_check();

-- First come, first served uses the server's clock, not each phone's clock (same as schema.sql, repeated
-- here so the order is right even if that part of schema.sql was never run). The time only changes when
-- someone switches between In and Out, so a squad change (combine, undo, approval) never moves anyone.
create or replace function public.rsvp_stamp()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    new.updated_at := now();
  else
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;
drop trigger if exists day_rsvps_stamp on public.day_rsvps;
create trigger day_rsvps_stamp before insert or update on public.day_rsvps
  for each row execute function public.rsvp_stamp();

drop policy if exists "rsvps read" on public.day_rsvps;
create policy "rsvps read" on public.day_rsvps for select to authenticated using (public.is_member(group_id));
drop policy if exists "rsvps insert own" on public.day_rsvps;
create policy "rsvps insert own" on public.day_rsvps for insert to authenticated
  with check (auth.uid() = user_id and public.is_member(group_id));
drop policy if exists "rsvps update own" on public.day_rsvps;
create policy "rsvps update own" on public.day_rsvps for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id and public.is_member(group_id));
drop policy if exists "rsvps delete own" on public.day_rsvps;
create policy "rsvps delete own" on public.day_rsvps for delete to authenticated using (auth.uid() = user_id);

-- Full-court alert bookkeeping (server only). One row per person per date, like sign-ups.
alter table public.court_notices add column if not exists group_id uuid references public.groups(id) on delete cascade;
update public.court_notices set group_id = public.ballers_group_id() where group_id is null;
alter table public.court_notices alter column group_id set default public.ballers_group_id();
alter table public.court_notices alter column group_id set not null;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.court_notices'::regclass and contype = 'p'
      and pg_get_constraintdef(oid) like '%group_id%'
  ) then
    alter table public.court_notices drop constraint if exists court_notices_pkey;
    alter table public.court_notices add constraint court_notices_pkey primary key (group_id, play_date, user_id);
  end if;
end $$;

-- ---------- Chat: club-wide (no squad), squad chats, and day chats ----------
alter table public.messages add column if not exists group_id uuid references public.groups(id) on delete cascade;
update public.messages set group_id = public.ballers_group_id() where group_id is null;
alter table public.messages alter column group_id set default public.ballers_group_id();
alter table public.messages alter column group_id set not null;
alter table public.messages add column if not exists squad_id uuid references public.squads(id) on delete cascade;
create index if not exists messages_group_room_idx on public.messages (group_id, room, created_at);

drop policy if exists "messages read" on public.messages;
create policy "messages read" on public.messages for select to authenticated
  using (public.can_see_room(group_id, squad_id, room));
drop policy if exists "messages insert own" on public.messages;
create policy "messages insert own" on public.messages for insert to authenticated
  with check (auth.uid() = user_id and public.can_see_room(group_id, squad_id, room));

drop policy if exists "reactions read" on public.message_reactions;
create policy "reactions read" on public.message_reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id));
drop policy if exists "reactions insert own" on public.message_reactions;
create policy "reactions insert own" on public.message_reactions for insert to authenticated
  with check (auth.uid() = user_id and exists (select 1 from public.messages m where m.id = message_id));

-- ---------- Live updates ----------
alter table public.combined_days replica identity full;
alter table public.squad_members replica identity full;
do $$
begin
  begin alter publication supabase_realtime add table public.combined_days; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.squad_members; exception when duplicate_object then null; end;
end $$;

-- ---------- The unused RYVL tables from the earlier draft ----------
drop table if exists public.ryvl_notices;
drop table if exists public.ryvl_signups;
drop function if exists public.ryvl_check();

-- ---------- One-time move into squads (only the first time the squads are made) ----------
do $$
declare
  club uuid := public.ballers_group_id();
  today date := (now() at time zone 'America/Denver')::date;
begin
  if club is null or exists (select 1 from public.squads where group_id = club) then
    return;
  end if;

  insert into public.squads (group_id, slug, name, fits, sort) values
    (club, '30-35', '3.0 – 3.5', array['3.0', '3.5'], 1),
    (club, '35-40', '3.5 – 4.0', array['3.5', '4.0'], 2);

  -- Members go into every squad their skill fits (3.5s in both). No skill: no squad until an admin sets one.
  insert into public.squad_members (squad_id, user_id, status)
    select s.id, gm.user_id, 'approved'
    from public.group_members gm
    join public.profiles p on p.id = gm.user_id
    join public.squads s on s.group_id = gm.group_id and p.skill_level = any(s.fits)
    where gm.group_id = club
    on conflict do nothing;

  -- Every existing sign-up goes on the person's own (first) squad's list. Times are kept.
  update public.day_rsvps r set squad_id = (
      select s.id from public.squad_members m join public.squads s on s.id = m.squad_id
      where s.group_id = club and m.user_id = r.user_id and m.status = 'approved'
      order by s.sort limit 1)
    where r.group_id = club and r.squad_id is null;

  -- Upcoming dates that already have sign-ups stay one shared list, so nobody's spot disappears.
  insert into public.combined_days (group_id, play_date)
    select distinct club, play_date from public.day_rsvps
    where group_id = club and play_date >= today and status = 'in'
    on conflict do nothing;
end $$;

-- ---------- Admins ----------
-- The app owner is an admin of every group they're in, now and whenever they're added as owner later.
update public.group_members set role = 'admin'
  where user_id in (select user_id from public.app_owners) and role <> 'admin';

create or replace function public.owner_is_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.group_members set role = 'admin' where user_id = new.user_id;
  return new;
end;
$$;
drop trigger if exists app_owners_admin on public.app_owners;
create trigger app_owners_admin after insert on public.app_owners
  for each row execute function public.owner_is_admin();
