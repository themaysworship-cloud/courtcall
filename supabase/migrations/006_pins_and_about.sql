-- Admin pins and the club's About page.
-- Pins: an admin can pin any message in any chat (club, squad, day, or a combined day's chat).
-- Pins show at the top of that chat for everyone who can see it, and stay until an admin unpins them.
-- About: every club member can read it; only admins can edit it, and edits show for everyone.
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
