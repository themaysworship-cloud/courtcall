# Member update: approval gate, squad lists and nudges, private phones, 1 on 1 messages

Approved by Colten on 2026-12-02. Branch `member-update` off `install-screen` (977b20ed, now main).
Nothing goes live from this branch. Database changes are in `supabase/migrations/007_members_and_messages.sql`,
rerunnable, keeping every existing row.

## 1. Invites wait for an admin
- `group_members.status` ('approved' | 'pending'). Existing rows become 'approved' (column default).
  `join_group` adds new people as 'pending'. Rejoining after removal is 'pending' again.
- `is_member(g)` means approved. Every existing policy that uses it (chat, pins, sign-ups, squads, About,
  combined days, members) now blocks pending people. `is_admin` also requires approved (owner aside).
- `in_club(g)` = any status. Pending people can read only: their own group_members row, their club's name
  (`groups`), the squads list, and their own squad requests. They can still pick a squad (`request_squad`).
- `profiles` read: yourself, people approved in a club where you're approved, and admins see pending people.
- `approve_member(g, target)` approves the club row and their pending squad requests in one step.
  `decline_member(g, target)` removes the row (member_left cleans squads). Admins only.
- `/api/member-waiting` (called after joining or picking a squad) alerts the club's admins once per join.
  `/api/member-approved` (called by the approving admin) tells the new person they're in.
- App: anyone with only pending clubs sees the Waiting for approval screen (squad pick + waiting state).

## 2. Squad lists and nudges
- Members screen tabs: All, then one per squad (people in both show in both). Admins also see a
  Waiting for approval card.
- Each unlocked day lists that list's approved members with no answer yet, each with a Nudge button.
- `nudges` table, primary key (group_id, play_date, target): one nudge per person per date, server enforced.
  `nudge(g, d, target, s)`: caller approved, target approved in that squad (either squad on a combined
  day), not already In, not yourself, day not locked. `/api/nudge` sends that one person:
  "Court 2 needs 1 more for Thu 5am. Tap to join." which opens that day.

## 3. Phone numbers, admins only
- Column privileges: `authenticated` can select every profiles column except `phone`.
- `my_phone()` returns your own. `club_phones(g)` returns numbers to admins only (empty otherwise).
- App: members see Message instead of Text/Call; admins keep Text and Call (plus Message).

## 4. Private 1 on 1 messages
- `dm_threads` (one per pair, user_a < user_b), `dm_messages`, `dm_reads` (last read per person),
  `dm_mutes` (own only), `dm_blocks` (own only).
- Read: only the two people. No admin or owner clause. Send: participant, both still approved in a shared
  club, no block either way. Server sets the time. Photos go in a private `dm` storage bucket under
  `<thread>/<sender>/`, readable only by the two people (signed URLs).
- `start_dm(other)`, `mark_dm_read(t)`, `set_dm_muted(t, on)`, `set_block(target, on)`, `my_dm_threads()`
  (list with other person, last line, time, unread, muted, blocked).
- `/api/dm-notify`: one alert per conversation until the person reads it (key includes their last read),
  skipped when muted or blocked.
- App: Chat tab gets Group chats / Messages switch at the top with an unread count; the Chat tab icon shows
  the count of unread conversations. Conversation opens full screen, mine right, theirs left, Seen under
  my last message once read.

## Tests
- `tests/migration007.test.ts` (PGlite): rerun twice, existing data kept, pending blocked from every table,
  approve/decline, phones hidden by every route, DMs private (admins and owner included), blocks, mutes,
  nudge rules and the one-per-day limit, storage policies.
- Pure helpers in `lib/` with unit tests (nudge text, inbox sorting/unread, members tabs).
- Phone-size screenshots against a throwaway local Postgres + PostgREST.

## Going live
1. Run migration 007 in Supabase SQL Editor. 2. Merge `member-update` to main right away (the old app reads
`profiles.*`, which loses the phone column, so it misbehaves until the new code is live).
