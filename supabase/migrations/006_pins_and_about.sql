-- Admin pins and the club's About page.
-- Pins: an admin can pin any message in any chat (club, squad, day, or a combined day's chat).
-- Pins show at the top of that chat for everyone who can see it, and stay until an admin unpins them.
-- About: every club member can read it; only admins can edit it, and edits show for everyone.
-- Stress-test fixes: days lock at 5:00am Denver, the server sets chat times and only real chat rooms are allowed,
-- each alert is sent once, removed members leave the lists cleanly, and the app owner can't be removed.
-- Run after 005. Paste this whole file into Supabase > SQL Editor and run it. It is safe to run more than once.

create table if not exists public.message_pins (
  message_id bigint primary key references public.messages(id) on delete cascade,
  group_id uuid not null references public.groups(id) on delete cascade,
  squad_id uuid references public.squads(id) on delete cascade,
  room text not null,
  pinned_by uuid references public.profiles(id) on delete set null,
  pinned_at timestamptz not null default now()
);
create index if not exists message_pins_room_idx on public.message_pins (group_id, room, pinned_at desc);

alter table public.message_pins enable row level security;

-- Everyone who can see the chat can see its pins.
drop policy if exists "pins read" on public.message_pins;
create policy "pins read" on public.message_pins for select to authenticated
  using (public.can_see_room(group_id, squad_id, room));

-- Nobody writes the table directly. Pinning and unpinning go through the two functions below, which check for an admin.
revoke insert, update, delete, truncate on public.message_pins from authenticated, anon, public;
revoke all on public.message_pins from anon;
grant select on public.message_pins to authenticated;

-- Pin a message. Only an admin of the message's club. Pinning an already pinned message changes nothing.
create or replace function public.pin_message(mid bigint)
returns void language plpgsql security definer set search_path = public as $$
declare m public.messages%rowtype;
begin
  select * into m from public.messages where id = mid;
  if not found then raise exception 'Message not found'; end if;
  if auth.uid() is null or not public.is_admin(m.group_id) then
    raise exception 'Only an admin can pin messages';
  end if;
  insert into public.message_pins (message_id, group_id, squad_id, room, pinned_by)
    values (m.id, m.group_id, m.squad_id, m.room, auth.uid())
    on conflict (message_id) do nothing;
end;
$$;

-- Unpin a message. Only an admin of the pin's club. Unpinning something that isn't pinned changes nothing.
create or replace function public.unpin_message(mid bigint)
returns void language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  select group_id into g from public.message_pins where message_id = mid;
  if not found then
    select group_id into g from public.messages where id = mid;
  end if;
  if auth.uid() is null or g is null or not public.is_admin(g) then
    raise exception 'Only an admin can unpin messages';
  end if;
  delete from public.message_pins where message_id = mid;
end;
$$;

revoke all on function public.pin_message(bigint) from public, anon;
revoke all on function public.unpin_message(bigint) from public, anon;
grant execute on function public.pin_message(bigint) to authenticated;
grant execute on function public.unpin_message(bigint) to authenticated;

-- Live updates, so a pin or unpin shows up on everyone's phone right away.
alter table public.message_pins replica identity full;
do $$
begin
  begin alter publication supabase_realtime add table public.message_pins; exception when duplicate_object then null; end;
end $$;

-- ---------- About page ----------
create table if not exists public.club_about (
  group_id uuid primary key references public.groups(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 10000),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.club_about enable row level security;

drop policy if exists "about read" on public.club_about;
create policy "about read" on public.club_about for select to authenticated
  using (public.is_member(group_id));

-- Nobody writes the table directly; admins save through set_club_about.
revoke insert, update, delete, truncate on public.club_about from authenticated, anon, public;
revoke all on public.club_about from anon;
grant select on public.club_about to authenticated;

create or replace function public.set_club_about(g uuid, new_body text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_admin(g) or not exists (select 1 from public.groups where id = g) then
    raise exception 'Only an admin can edit the About page';
  end if;
  if new_body is null or btrim(new_body) = '' then raise exception 'About can''t be empty'; end if;
  if char_length(new_body) > 10000 then raise exception 'About is too long (10,000 characters at most)'; end if;
  insert into public.club_about (group_id, body, updated_by, updated_at)
    values (g, new_body, auth.uid(), now())
    on conflict (group_id) do update set body = excluded.body, updated_by = excluded.updated_by, updated_at = now();
end;
$$;
revoke all on function public.set_club_about(uuid, text) from public, anon;
grant execute on function public.set_club_about(uuid, text) to authenticated;

-- First draft for RYVL RIVALS. Only added when there's no About yet, so a rerun keeps an admin's edits.
insert into public.club_about (group_id, body)
select g.id, $about$## RYVL RIVALS
A skill based, competitive and fun morning group that tracks games and emphasizes consistency and improvement.

## Rules
- Court Reserve sign up required before 7 am.
- No point is worth community, keep attitudes competitive and kind.

## When and where
Monday to Saturday, 5 to 7am at Springs East Pickleball.

## Squads
- There are two squads: 3.0 – 3.5 and 3.5 – 4.0.
- A 3.5 can be in both.
- An admin approves which squad you're in.

## Courts
- Courts fill first come, first served, in the order people sign up.
- A new court opens for every 4 players, with no limit on courts.
- Anyone past a full court waits until the next 4th player opens another one.

## Guests
- 3.5 – 4.0 players can join 3.0 – 3.5 days as guests when there's room.
- Squad members go ahead of guests. A guest who gets bumped gets an alert.

## Combined mornings
An admin can combine both squads for a morning, so everyone shares one list. They can undo it until 5:00am that day.

## Chat
There's a club chat, a chat for each squad and a chat for each day. Admins can pin important messages to the top.$about$
from public.groups g where g.slug = 'ballers'
on conflict (group_id) do nothing;

alter table public.club_about replica identity full;
do $$
begin
  begin alter publication supabase_realtime add table public.club_about; exception when duplicate_object then null; end;
end $$;

-- ======================================================================
-- Stress-test fixes
-- ======================================================================

-- ---------- Days lock at 5:00am Denver ----------
-- True from 5:00am Denver time on the play date onward (past days are locked too).
create or replace function public.day_locked(d date, at timestamptz default now())
returns boolean language sql stable as $$
  select (at at time zone 'America/Denver') >= (d + time '05:00')
$$;

-- Same as 005, plus: no In/Out changes once a day is locked. SQL Editor changes (no signed-in user) skip the checks.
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
  if public.day_locked(new.play_date) or (tg_op = 'UPDATE' and public.day_locked(old.play_date)) then
    raise exception 'That day closed at 5:00am. Sign-ups can''t change after that.';
  end if;
  new.guest := false;
  if new.status <> 'in' then return new; end if;

  select coalesce(array_agg(s.id order by s.sort), '{}') into mine
    from public.squad_members m join public.squads s on s.id = m.squad_id
    where s.group_id = new.group_id and m.user_id = new.user_id and m.status = 'approved';
  if cardinality(mine) = 0 then
    raise exception 'An admin needs to approve your squad first';
  end if;

  combined := public.is_combined(new.group_id, new.play_date);
  if new.squad_id is null then new.squad_id := mine[1]; end if;
  select * into target from public.squads where id = new.squad_id and group_id = new.group_id;
  if target.id is null then raise exception 'That squad isn''t in this club'; end if;

  if combined then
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

drop policy if exists "rsvps delete own" on public.day_rsvps;
create policy "rsvps delete own" on public.day_rsvps for delete to authenticated
  using (auth.uid() = user_id and not public.day_locked(play_date));

-- ---------- Chat: the server sets the time, and only real rooms ----------
create or replace function public.message_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare ok boolean := false;
begin
  -- The phone's clock never decides a message's time.
  new.created_at := now();
  if new.room = 'general' then
    ok := new.squad_id is null;
  elsif new.room = 'squad' then
    ok := new.squad_id is not null;
  elsif new.room ~ '^day-\d{4}-\d{2}-\d{2}$' then
    begin
      ok := to_char(substr(new.room, 5)::date, 'YYYY-MM-DD') = substr(new.room, 5);
    exception when others then
      ok := false;
    end;
  end if;
  if ok and new.squad_id is not null then
    ok := exists (select 1 from public.squads where id = new.squad_id and group_id = new.group_id);
  end if;
  if not ok then raise exception 'That chat doesn''t exist'; end if;
  return new;
end;
$$;
drop trigger if exists messages_check on public.messages;
create trigger messages_check before insert on public.messages
  for each row execute function public.message_check();
-- Messages already dated in the future come back to now, so nothing stays stuck at the top.
update public.messages set created_at = now() where created_at > now() + interval '1 minute';

-- ---------- Each alert goes out once ----------
-- Server only: a key per alert (one chat message, one person's drop, one combine or split).
create table if not exists public.sent_alerts (
  key text primary key,
  sent_at timestamptz not null default now()
);
alter table public.sent_alerts enable row level security;
revoke all on public.sent_alerts from authenticated, anon, public;

-- True the first time a key is claimed, false every time after.
create or replace function public.claim_alert(k text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.sent_alerts (key) values (k) on conflict (key) do nothing;
  return found;
end;
$$;
revoke all on function public.claim_alert(text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on public.sent_alerts to service_role';
    execute 'grant execute on function public.claim_alert(text) to service_role';
  end if;
end $$;

-- A record of each real combine and split, so the server alerts once per change.
create table if not exists public.day_changes (
  id bigint generated always as identity primary key,
  group_id uuid not null references public.groups(id) on delete cascade,
  play_date date not null,
  kind text not null check (kind in ('combined', 'split')),
  changed_by uuid references public.profiles(id) on delete set null,
  changed_at timestamptz not null default now()
);
create index if not exists day_changes_day_idx on public.day_changes (group_id, play_date, changed_at desc);
alter table public.day_changes enable row level security;
revoke all on public.day_changes from authenticated, anon, public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on public.day_changes to service_role';
  end if;
end $$;

create or replace function public.combine_day(g uuid, d date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(g) then raise exception 'Only an admin can combine days'; end if;
  if not public.before_cutoff(d) then raise exception 'Too late: days can only be combined until 5:00am that morning'; end if;
  insert into public.combined_days (group_id, play_date, created_by) values (g, d, auth.uid()) on conflict do nothing;
  if found then
    insert into public.day_changes (group_id, play_date, kind, changed_by) values (g, d, 'combined', auth.uid());
  end if;
end;
$$;

create or replace function public.uncombine_day(g uuid, d date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(g) then raise exception 'Only an admin can split days'; end if;
  if not public.before_cutoff(d) then raise exception 'Too late: days can only be split until 5:00am that morning'; end if;
  if exists (select 1 from public.day_rsvps where group_id = g and play_date = d and status = 'in' and squad_id is null) then
    raise exception 'Someone signed up for this day has no squad yet. Put them in a squad first, then split the day.';
  end if;
  delete from public.combined_days where group_id = g and play_date = d;
  if found then
    insert into public.day_changes (group_id, play_date, kind, changed_by) values (g, d, 'split', auth.uid());
  end if;
end;
$$;

-- ---------- Removing members ----------
-- After a squad change or removal: take the person off every upcoming list they can no longer be on.
-- Locked days (today after 5:00am, and the past) are kept as they happened.
create or replace function public.tidy_signups(g uuid, target uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  mine uuid[];
  host_squad uuid;
  from_squad uuid;
begin
  select coalesce(array_agg(s.id order by s.sort), '{}') into mine
    from public.squad_members m join public.squads s on s.id = m.squad_id
    where s.group_id = g and m.user_id = target and m.status = 'approved';
  select id into host_squad from public.squads where group_id = g and slug = '30-35';
  select id into from_squad from public.squads where group_id = g and slug = '35-40';

  if not exists (select 1 from public.group_members where group_id = g and user_id = target) or cardinality(mine) = 0 then
    delete from public.day_rsvps where group_id = g and user_id = target and not public.day_locked(play_date);
    return;
  end if;
  -- Combined days: one shared list, so keep the spot on a squad they're still in.
  update public.day_rsvps r set squad_id = mine[1]
    where r.group_id = g and r.user_id = target and not public.day_locked(r.play_date)
      and public.is_combined(g, r.play_date) and not (coalesce(r.squad_id = any(mine), false));
  -- Still allowed on a 3.0 – 3.5 day only as a guest (in 3.5 – 4.0 now): stays, behind squad members.
  update public.day_rsvps r set guest = true
    where r.group_id = g and r.user_id = target and not public.day_locked(r.play_date)
      and not public.is_combined(g, r.play_date) and r.status = 'in'
      and r.squad_id = host_squad and not (host_squad = any(mine)) and from_squad = any(mine);
  -- Other days: keep their own squads' lists, and 3.0 – 3.5 days as a guest only while still in 3.5 – 4.0.
  delete from public.day_rsvps r
    where r.group_id = g and r.user_id = target and not public.day_locked(r.play_date)
      and not public.is_combined(g, r.play_date)
      and not coalesce(r.squad_id = any(mine), false)
      and not (r.squad_id = host_squad and from_squad = any(mine));
end;
$$;
revoke all on function public.tidy_signups(uuid, uuid) from public, anon, authenticated;

-- Same as 005, plus: taking someone out of a squad takes them off that squad's upcoming lists.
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
    update public.day_rsvps set squad_id = s
      where group_id = gid and user_id = target and squad_id is null and not public.day_locked(play_date);
  else
    delete from public.squad_members where squad_id = s and user_id = target;
    perform public.tidy_signups(gid, target);
  end if;
end;
$$;

-- The app owner is always an admin.
create or replace function public.set_role(g uuid, target uuid, new_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(g) then raise exception 'Only an admin can make admins'; end if;
  if new_role not in ('admin', 'member') then raise exception 'Unknown role'; end if;
  if new_role <> 'admin' and exists (select 1 from public.app_owners where user_id = target) then
    raise exception 'The app owner is always an admin';
  end if;
  update public.group_members set role = new_role where group_id = g and user_id = target;
  if not found then raise exception 'That person isn''t in the club'; end if;
end;
$$;

-- Nobody else can take the app owner out of a club.
create or replace function public.protect_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and auth.uid() <> old.user_id
     and exists (select 1 from public.app_owners where user_id = old.user_id) then
    raise exception 'The app owner can''t be removed from the club';
  end if;
  return old;
end;
$$;
drop trigger if exists group_members_protect_owner on public.group_members;
create trigger group_members_protect_owner before delete on public.group_members
  for each row execute function public.protect_owner();

-- Whenever someone leaves or is removed: their squad approvals go (so the old invite link needs a new
-- approval) and their upcoming sign-ups come off the lists.
create or replace function public.member_left()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.squad_members m using public.squads s
    where s.id = m.squad_id and s.group_id = old.group_id and m.user_id = old.user_id;
  delete from public.day_rsvps
    where group_id = old.group_id and user_id = old.user_id and not public.day_locked(play_date);
  return old;
end;
$$;
drop trigger if exists group_members_left on public.group_members;
create trigger group_members_left after delete on public.group_members
  for each row execute function public.member_left();

-- Admin only: take someone out of the club.
create or replace function public.remove_member(g uuid, target uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(g) then raise exception 'Only an admin can remove members'; end if;
  if target = auth.uid() then raise exception 'You can''t remove yourself here'; end if;
  if exists (select 1 from public.app_owners where user_id = target) then
    raise exception 'The app owner can''t be removed from the club';
  end if;
  delete from public.group_members where group_id = g and user_id = target;
  if not found then raise exception 'That person isn''t in the club'; end if;
end;
$$;

-- Admin only: a new invite code, so the old link stops working.
create or replace function public.reset_invite_code(g uuid)
returns text language plpgsql security definer set search_path = public as $$
declare code text;
begin
  if not public.is_admin(g) then raise exception 'Only an admin can change the invite code'; end if;
  code := public.new_invite_code();
  update public.groups set invite_code = code where id = g;
  if not found then raise exception 'That club doesn''t exist'; end if;
  return code;
end;
$$;

-- Members can see who the app owner is (the app hides Remove for them).
create or replace function public.club_owner_ids(g uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select o.user_id from public.app_owners o
  join public.group_members m on m.user_id = o.user_id and m.group_id = g
  where public.is_member(g)
$$;

revoke all on function public.remove_member(uuid, uuid) from public, anon;
revoke all on function public.reset_invite_code(uuid) from public, anon;
revoke all on function public.club_owner_ids(uuid) from public, anon;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.reset_invite_code(uuid) to authenticated;
grant execute on function public.club_owner_ids(uuid) to authenticated;
