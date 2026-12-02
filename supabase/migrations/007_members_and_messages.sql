-- 007: new members wait for an admin, squad nudges, phone numbers for admins only, private 1 on 1 messages.
-- Paste into Supabase > SQL Editor and run once, after 006. Safe to run again: it keeps every member,
-- sign-up, squad, chat message, pin and the About page. Everyone already in the club stays in.

-- ======================================================================
-- 1. New members wait for an admin
-- ======================================================================

-- Everyone already in a club is approved (the column default fills existing rows).
alter table public.group_members add column if not exists status text not null default 'approved';
alter table public.group_members add column if not exists approved_at timestamptz;
alter table public.group_members add column if not exists approved_by uuid references public.profiles(id) on delete set null;
do $$
begin
  alter table public.group_members add constraint group_members_status_check check (status in ('approved', 'pending'));
exception when duplicate_object then null;
end $$;
create index if not exists group_members_pending_idx on public.group_members (group_id) where status = 'pending';

-- Approved in this club. Every rule that used is_member (chat, pins, sign-ups, squads, About, members)
-- now leaves out people still waiting for approval.
create or replace function public.is_member(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.group_members where group_id = g and user_id = auth.uid() and status = 'approved'
  )
$$;

-- In the club at all, approved or still waiting.
create or replace function public.in_club(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = g and user_id = auth.uid())
$$;

create or replace function public.is_admin(g uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_owner() or exists (
    select 1 from public.group_members
    where group_id = g and user_id = auth.uid() and role = 'admin' and status = 'approved'
  )
$$;

-- Approved somewhere (for the old tables that aren't tied to a club).
create or replace function public.is_approved_anywhere()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where user_id = auth.uid() and status = 'approved')
$$;

-- Whose profile I can read: people approved in a club where I'm approved, and, for admins,
-- the people waiting to get into their club.
create or replace function public.shares_group(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.group_members a
    join public.group_members b on b.group_id = a.group_id
    where a.user_id = auth.uid() and b.user_id = other
      and a.status = 'approved'
      and (b.status = 'approved' or a.role = 'admin')
  )
$$;

-- Invite codes now add people as waiting. Someone already in keeps their place.
create or replace function public.join_group(code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select id into gid from public.groups
    where invite_code = upper(regexp_replace(coalesce(code, ''), '[^A-Za-z0-9]', '', 'g'));
  if gid is null then raise exception 'That invite code didn''t work. Check it and try again.'; end if;
  insert into public.group_members (group_id, user_id, status) values (gid, auth.uid(), 'pending')
    on conflict do nothing;
  return gid;
end;
$$;

-- Someone waiting can still pick the squad they want, so the admin approves both at once.
create or replace function public.request_squad(s uuid)
returns void language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  select group_id into gid from public.squads where id = s;
  if gid is null or not public.in_club(gid) then raise exception 'Join the club first'; end if;
  insert into public.squad_members (squad_id, user_id, status) values (s, auth.uid(), 'pending')
    on conflict do nothing;
end;
$$;

-- Admin only: let someone in, along with the squads they asked for.
create or replace function public.approve_member(g uuid, target uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(g) then raise exception 'Only an admin can approve new members'; end if;
  update public.group_members set status = 'approved', approved_at = now(), approved_by = auth.uid()
    where group_id = g and user_id = target and status = 'pending';
  if not found then
    if exists (select 1 from public.group_members where group_id = g and user_id = target) then
      return; -- already approved (two admins tapped at once)
    end if;
    raise exception 'That person isn''t waiting to join any more';
  end if;
  update public.squad_members m set status = 'approved'
    from public.squads s
    where s.id = m.squad_id and s.group_id = g and m.user_id = target and m.status = 'pending';
end;
$$;

-- Admin only: turn someone down. They'd need the invite link and a new approval to try again.
create or replace function public.decline_member(g uuid, target uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(g) then raise exception 'Only an admin can turn down new members'; end if;
  delete from public.group_members where group_id = g and user_id = target and status = 'pending';
  if not found then raise exception 'That person isn''t waiting to join any more'; end if;
end;
$$;

-- Only approved members can be made admins.
create or replace function public.set_role(g uuid, target uuid, new_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(g) then raise exception 'Only an admin can make admins'; end if;
  if new_role not in ('admin', 'member') then raise exception 'Unknown role'; end if;
  if new_role <> 'admin' and exists (select 1 from public.app_owners where user_id = target) then
    raise exception 'The app owner is always an admin';
  end if;
  update public.group_members set role = new_role where group_id = g and user_id = target and status = 'approved';
  if not found then raise exception 'That person isn''t in the club'; end if;
end;
$$;

-- The app owner never waits.
create or replace function public.owner_is_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.group_members set role = 'admin', status = 'approved' where user_id = new.user_id;
  return new;
end;
$$;
update public.group_members m set status = 'approved'
  where m.status = 'pending' and exists (select 1 from public.app_owners o where o.user_id = m.user_id);

revoke all on function public.in_club(uuid) from public, anon;
revoke all on function public.is_approved_anywhere() from public, anon;
revoke all on function public.approve_member(uuid, uuid) from public, anon;
revoke all on function public.decline_member(uuid, uuid) from public, anon;
grant execute on function public.in_club(uuid) to authenticated;
grant execute on function public.is_approved_anywhere() to authenticated;
grant execute on function public.approve_member(uuid, uuid) to authenticated;
grant execute on function public.decline_member(uuid, uuid) to authenticated;

-- Approved members can leave and admins can remove people, but someone waiting can't delete their own
-- row (that would let them rejoin and alert the admins again). An admin's Decline takes them out instead.
drop policy if exists "group members leave" on public.group_members;
create policy "group members leave" on public.group_members for delete to authenticated
  using ((auth.uid() = user_id and status = 'approved') or public.is_admin(group_id));

-- Who can read what, now that some people are waiting.
drop policy if exists "group members read" on public.group_members;
create policy "group members read" on public.group_members for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_admin(group_id)
    or (status = 'approved' and public.is_member(group_id))
  );

-- Someone waiting sees their club's name on the waiting screen (they already have its invite code).
drop policy if exists "groups read" on public.groups;
create policy "groups read" on public.groups for select to authenticated
  using (public.in_club(id) or public.is_owner());

-- Someone waiting can see the squads to pick one.
drop policy if exists "squads read" on public.squads;
create policy "squads read" on public.squads for select to authenticated
  using (public.in_club(group_id));

-- Squad lists: your own rows; approved members see approved members' squads; admins see everyone's.
drop policy if exists "squad members read" on public.squad_members;
create policy "squad members read" on public.squad_members for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.squads s
      where s.id = squad_members.squad_id
        and (
          public.is_admin(s.group_id)
          or (
            public.is_member(s.group_id)
            and exists (
              select 1 from public.group_members gm
              where gm.group_id = s.group_id and gm.user_id = squad_members.user_id and gm.status = 'approved'
            )
          )
        )
    )
  );

-- The old tables from before clubs: approved people only.
drop policy if exists "sessions read" on public.sessions;
create policy "sessions read" on public.sessions for select to authenticated using (public.is_approved_anywhere());
drop policy if exists "signups read" on public.signups;
create policy "signups read" on public.signups for select to authenticated using (public.is_approved_anywhere());

-- Live updates: someone waiting sees the moment they're approved, and admins see new people waiting.
-- (Each person only receives rows they're allowed to read.)
do $$
begin
  begin alter publication supabase_realtime add table public.group_members; exception when duplicate_object then null; end;
end $$;

-- ======================================================================
-- 2. Phone numbers: admins only
-- ======================================================================

-- Nobody reads the phone column directly any more. Everything else on a profile stays readable.
revoke select on public.profiles from authenticated, anon, public;
grant select (id, full_name, avatar_url, skill_level, bio, created_at, chat_alerts) on public.profiles to authenticated;

-- Your own number.
create or replace function public.my_phone()
returns text language sql stable security definer set search_path = public as $$
  select phone from public.profiles where id = auth.uid()
$$;

-- Admins only: the numbers of everyone in their club (including people waiting). Others get nothing.
create or replace function public.club_phones(g uuid)
returns table (user_id uuid, phone text) language sql stable security definer set search_path = public as $$
  select p.id, p.phone
  from public.group_members m join public.profiles p on p.id = m.user_id
  where m.group_id = g and public.is_admin(g)
$$;

revoke all on function public.my_phone() from public, anon;
revoke all on function public.club_phones(uuid) from public, anon;
grant execute on function public.my_phone() to authenticated;
grant execute on function public.club_phones(uuid) to authenticated;

-- ======================================================================
-- 3. Nudges: one per person per day
-- ======================================================================

create table if not exists public.nudges (
  id bigint generated always as identity unique,
  group_id uuid not null references public.groups(id) on delete cascade,
  play_date date not null,
  target uuid not null references public.profiles(id) on delete cascade,
  squad_id uuid references public.squads(id) on delete set null,
  sent_by uuid references public.profiles(id) on delete set null,
  sent_at timestamptz not null default now(),
  primary key (group_id, play_date, target)
);
create index if not exists nudges_sender_idx on public.nudges (sent_by, sent_at);
alter table public.nudges enable row level security;
drop policy if exists "nudges read" on public.nudges;
create policy "nudges read" on public.nudges for select to authenticated using (public.is_member(group_id));
-- Nudges only go out through nudge().
revoke insert, update, delete, truncate on public.nudges from authenticated, anon, public;
revoke all on public.nudges from anon;
grant select on public.nudges to authenticated;

-- Any approved member: ask one squad member who hasn't signed up to fill a court that morning.
create or replace function public.nudge(g uuid, d date, target uuid, s uuid)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  nid bigint;
  who text;
begin
  if auth.uid() is null or not public.is_member(g) then raise exception 'Only club members can nudge'; end if;
  if target = auth.uid() then raise exception 'You can''t nudge yourself'; end if;
  if public.day_locked(d) then raise exception 'That day closed at 5:00am'; end if;
  -- Only the next two weeks (today through 13 days ahead, Denver), the days the Week screen offers Nudge.
  if d > (now() at time zone 'America/Denver')::date + 13 then
    raise exception 'Nudges only go out for the next two weeks';
  end if;
  -- And at most 20 a day from any one person, so nobody can buzz the club over and over.
  if (
    select count(*) from public.nudges
    where sent_by = auth.uid()
      and (sent_at at time zone 'America/Denver')::date = (now() at time zone 'America/Denver')::date
  ) >= 20 then
    raise exception 'You''ve sent 20 nudges today. Try again tomorrow';
  end if;
  select coalesce(nullif(split_part(full_name, ' ', 1), ''), 'That member') into who from public.profiles where id = target;
  if not exists (select 1 from public.group_members where group_id = g and user_id = target and status = 'approved') then
    raise exception 'That person isn''t in the club';
  end if;
  if not exists (select 1 from public.squads where id = s and group_id = g) then
    raise exception 'That squad isn''t in this club';
  end if;
  if not exists (
    select 1 from public.squad_members m join public.squads q on q.id = m.squad_id
    where m.user_id = target and m.status = 'approved'
      and (m.squad_id = s or (q.group_id = g and public.is_combined(g, d)))
  ) then
    raise exception '% isn''t on that list', who;
  end if;
  if exists (select 1 from public.day_rsvps where group_id = g and play_date = d and user_id = target and status = 'in') then
    raise exception '% is already in that day', who;
  end if;
  insert into public.nudges (group_id, play_date, target, squad_id, sent_by)
    values (g, d, target, s, auth.uid())
    on conflict do nothing
    returning id into nid;
  if nid is null then raise exception '% already got a nudge for that day', who; end if;
  return nid;
end;
$$;
revoke all on function public.nudge(uuid, date, uuid, uuid) from public, anon;
grant execute on function public.nudge(uuid, date, uuid, uuid) to authenticated;

alter table public.nudges replica identity full;
do $$
begin
  begin alter publication supabase_realtime add table public.nudges; exception when duplicate_object then null; end;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on public.nudges to service_role';
  end if;
end $$;

-- ======================================================================
-- 4. Private 1 on 1 messages
-- ======================================================================
-- Only the two people in a conversation can read it. There is no admin or owner exception.

create table if not exists public.dm_threads (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references public.profiles(id) on delete cascade,
  user_b uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_at timestamptz,
  check (user_a < user_b),
  unique (user_a, user_b)
);

create table if not exists public.dm_messages (
  id bigint generated always as identity primary key,
  thread_id uuid not null references public.dm_threads(id) on delete cascade,
  sender uuid not null references public.profiles(id) on delete cascade,
  body text not null default '',
  image_path text,
  created_at timestamptz not null default now(),
  check (char_length(body) <= 2000 and (char_length(btrim(body)) > 0 or image_path is not null))
);
create index if not exists dm_messages_thread_idx on public.dm_messages (thread_id, created_at desc, id desc);

-- When each person last read each conversation (used for unread dots and "Seen").
create table if not exists public.dm_reads (
  thread_id uuid not null references public.dm_threads(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_at timestamptz not null default 'epoch',
  primary key (thread_id, user_id)
);

-- Muted conversations (no alerts). Only you can see your own.
create table if not exists public.dm_mutes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  thread_id uuid not null references public.dm_threads(id) on delete cascade,
  primary key (user_id, thread_id)
);

-- Blocks. Only you can see who you blocked. While a block stands, neither person can message the other.
create table if not exists public.dm_blocks (
  blocker uuid not null references public.profiles(id) on delete cascade,
  blocked uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);

alter table public.dm_threads enable row level security;
alter table public.dm_messages enable row level security;
alter table public.dm_reads enable row level security;
alter table public.dm_mutes enable row level security;
alter table public.dm_blocks enable row level security;

create or replace function public.is_dm_participant(t uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.dm_threads where id = t and auth.uid() in (user_a, user_b))
$$;

-- Both approved in the same club, not the same person, and no block either way.
create or replace function public.can_dm(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and other is not null and other <> auth.uid()
    and exists (
      select 1 from public.group_members a join public.group_members b on b.group_id = a.group_id
      where a.user_id = auth.uid() and b.user_id = other and a.status = 'approved' and b.status = 'approved'
    )
    and not exists (
      select 1 from public.dm_blocks
      where (blocker = auth.uid() and blocked = other) or (blocker = other and blocked = auth.uid())
    )
$$;

create or replace function public.dm_other(t uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select case when user_a = auth.uid() then user_b when user_b = auth.uid() then user_a end
  from public.dm_threads where id = t
$$;

drop policy if exists "dm threads read" on public.dm_threads;
create policy "dm threads read" on public.dm_threads for select to authenticated
  using (auth.uid() in (user_a, user_b));

drop policy if exists "dm messages read" on public.dm_messages;
create policy "dm messages read" on public.dm_messages for select to authenticated
  using (public.is_dm_participant(thread_id));
drop policy if exists "dm messages send" on public.dm_messages;
create policy "dm messages send" on public.dm_messages for insert to authenticated
  with check (sender = auth.uid() and public.is_dm_participant(thread_id) and public.can_dm(public.dm_other(thread_id)));

drop policy if exists "dm reads read" on public.dm_reads;
create policy "dm reads read" on public.dm_reads for select to authenticated
  using (public.is_dm_participant(thread_id));

drop policy if exists "dm mutes read own" on public.dm_mutes;
create policy "dm mutes read own" on public.dm_mutes for select to authenticated using (user_id = auth.uid());

drop policy if exists "dm blocks read own" on public.dm_blocks;
create policy "dm blocks read own" on public.dm_blocks for select to authenticated using (blocker = auth.uid());

-- The app reads these tables and sends messages; everything else goes through the functions below.
revoke all on public.dm_threads, public.dm_messages, public.dm_reads, public.dm_mutes, public.dm_blocks from anon, public;
revoke insert, update, delete, truncate on public.dm_threads, public.dm_reads, public.dm_mutes, public.dm_blocks from authenticated;
revoke update, delete, truncate on public.dm_messages from authenticated;
grant select on public.dm_threads, public.dm_messages, public.dm_reads, public.dm_mutes, public.dm_blocks to authenticated;
grant insert (thread_id, sender, body, image_path) on public.dm_messages to authenticated;

-- Every message: the server sets the time, photos must be stored in this conversation's own folder,
-- and sending counts as reading.
create or replace function public.dm_message_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  new.body := coalesce(new.body, '');
  if new.image_path is not null and (
    new.image_path not like (new.thread_id::text || '/' || new.sender::text || '/%')
    or position('..' in new.image_path) > 0
  ) then
    raise exception 'That photo doesn''t belong to this conversation';
  end if;
  update public.dm_threads set last_at = new.created_at where id = new.thread_id;
  insert into public.dm_reads (thread_id, user_id, last_read_at) values (new.thread_id, new.sender, new.created_at)
    on conflict (thread_id, user_id) do update set last_read_at = greatest(public.dm_reads.last_read_at, excluded.last_read_at);
  return new;
end;
$$;
drop trigger if exists dm_messages_check on public.dm_messages;
create trigger dm_messages_check before insert on public.dm_messages
  for each row execute function public.dm_message_check();

-- Open (or find) the conversation with someone.
create or replace function public.start_dm(other uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  t uuid;
  a uuid := least(auth.uid(), other);
  b uuid := greatest(auth.uid(), other);
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select id into t from public.dm_threads where user_a = a and user_b = b;
  if t is not null then return t; end if; -- an existing conversation always opens, even if you can't reply
  if not public.can_dm(other) then raise exception 'You can''t message this person'; end if;
  insert into public.dm_threads (user_a, user_b) values (a, b) on conflict (user_a, user_b) do nothing;
  select id into t from public.dm_threads where user_a = a and user_b = b;
  insert into public.dm_reads (thread_id, user_id) values (t, a), (t, b) on conflict do nothing;
  return t;
end;
$$;

create or replace function public.mark_dm_read(t uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_dm_participant(t) then raise exception 'Conversation not found'; end if;
  insert into public.dm_reads (thread_id, user_id, last_read_at) values (t, auth.uid(), now())
    on conflict (thread_id, user_id) do update set last_read_at = now();
end;
$$;

create or replace function public.set_dm_muted(t uuid, muted boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_dm_participant(t) then raise exception 'Conversation not found'; end if;
  if muted then
    insert into public.dm_mutes (user_id, thread_id) values (auth.uid(), t) on conflict do nothing;
  else
    delete from public.dm_mutes where user_id = auth.uid() and thread_id = t;
  end if;
end;
$$;

create or replace function public.set_block(target uuid, blocked boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or target is null or target = auth.uid() then raise exception 'You can''t block yourself'; end if;
  if blocked then
    insert into public.dm_blocks (blocker, blocked) values (auth.uid(), target) on conflict do nothing;
  else
    delete from public.dm_blocks where blocker = auth.uid() and dm_blocks.blocked = target;
  end if;
end;
$$;

-- My conversations, newest first, with what the Messages list shows.
create or replace function public.my_dm_threads()
returns table (
  thread_id uuid,
  other_id uuid,
  last_body text,
  last_has_photo boolean,
  last_sender uuid,
  last_at timestamptz,
  unread boolean,
  muted boolean,
  blocked boolean,
  can_reply boolean,
  other_read_at timestamptz
) language sql stable security definer set search_path = public as $$
  select
    t.id,
    o.other,
    lm.body,
    lm.image_path is not null,
    lm.sender,
    lm.created_at,
    lm.sender <> auth.uid() and lm.created_at > coalesce(mr.last_read_at, 'epoch'),
    exists (select 1 from public.dm_mutes x where x.user_id = auth.uid() and x.thread_id = t.id),
    exists (select 1 from public.dm_blocks x where x.blocker = auth.uid() and x.blocked = o.other),
    public.can_dm(o.other),
    coalesce(orr.last_read_at, 'epoch')
  from public.dm_threads t
  cross join lateral (select case when t.user_a = auth.uid() then t.user_b else t.user_a end as other) o
  join lateral (
    select m.body, m.image_path, m.sender, m.created_at from public.dm_messages m
    where m.thread_id = t.id order by m.created_at desc, m.id desc limit 1
  ) lm on true
  left join public.dm_reads mr on mr.thread_id = t.id and mr.user_id = auth.uid()
  left join public.dm_reads orr on orr.thread_id = t.id and orr.user_id = o.other
  where auth.uid() in (t.user_a, t.user_b)
  order by lm.created_at desc
$$;

revoke all on function public.is_dm_participant(uuid) from public, anon;
revoke all on function public.can_dm(uuid) from public, anon;
revoke all on function public.dm_other(uuid) from public, anon;
revoke all on function public.start_dm(uuid) from public, anon;
revoke all on function public.mark_dm_read(uuid) from public, anon;
revoke all on function public.set_dm_muted(uuid, boolean) from public, anon;
revoke all on function public.set_block(uuid, boolean) from public, anon;
revoke all on function public.my_dm_threads() from public, anon;
grant execute on function public.is_dm_participant(uuid) to authenticated;
grant execute on function public.can_dm(uuid) to authenticated;
grant execute on function public.dm_other(uuid) to authenticated;
grant execute on function public.start_dm(uuid) to authenticated;
grant execute on function public.mark_dm_read(uuid) to authenticated;
grant execute on function public.set_dm_muted(uuid, boolean) to authenticated;
grant execute on function public.set_block(uuid, boolean) to authenticated;
grant execute on function public.my_dm_threads() to authenticated;

-- Private photos: stored at <conversation>/<sender>/<file>, readable only by the two people.
create or replace function public.dm_photo_ok(path text, writing boolean)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  parts text[] := string_to_array(coalesce(path, ''), '/');
  t uuid;
begin
  if cardinality(parts) < 3 then return false; end if;
  begin
    t := parts[1]::uuid;
  exception when others then
    return false;
  end;
  if not public.is_dm_participant(t) then return false; end if;
  if writing then
    return parts[2] = auth.uid()::text and public.can_dm(public.dm_other(t));
  end if;
  return true;
end;
$$;
revoke all on function public.dm_photo_ok(text, boolean) from public, anon;
grant execute on function public.dm_photo_ok(text, boolean) to authenticated;

insert into storage.buckets (id, name, public) values ('dm', 'dm', false) on conflict (id) do update set public = false;
drop policy if exists "dm photos read" on storage.objects;
create policy "dm photos read" on storage.objects for select to authenticated
  using (bucket_id = 'dm' and public.dm_photo_ok(name, false));
drop policy if exists "dm photos upload" on storage.objects;
create policy "dm photos upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'dm' and public.dm_photo_ok(name, true));

-- Live updates for new messages and "Seen" (each person only receives rows they're allowed to read).
alter table public.dm_messages replica identity full;
alter table public.dm_reads replica identity full;
do $$
begin
  begin alter publication supabase_realtime add table public.dm_messages; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.dm_reads; exception when duplicate_object then null; end;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on public.dm_threads, public.dm_messages, public.dm_reads, public.dm_mutes, public.dm_blocks to service_role';
    execute 'grant select on public.profiles to service_role';
  end if;
end $$;
