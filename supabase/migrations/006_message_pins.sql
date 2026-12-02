-- Admin pins: an admin can pin any message in any chat (club, squad, day, or a combined day's chat).
-- Pins show at the top of that chat for everyone who can see it, and stay until an admin unpins them.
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
