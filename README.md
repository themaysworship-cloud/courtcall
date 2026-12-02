# Court Call: pickleball court signups and group chat

A phone-friendly web app for a pickleball group:

- **Courts**: Monday through Saturday, the 5–7am court time. Tap **In** or **Out** for each day and see how many are playing, who is out, and who has not answered. Change the time in `lib/config.ts`.
- **Chat**: a live group chat, plus a separate chat for each court time.
- **Members**: everyone's photo, name, skill level and cell number, with one tap to text or call.
- **Profile**: upload a profile photo and edit your details.

Members add it to their home screen (Share → Add to Home Screen on iPhone, menu → Install app on Android) and it opens like a normal app.

## Stack

Next.js 15 (React) for the app, Supabase for sign-in, the Postgres database, photo storage and live updates.

## Setup (about 10 minutes)

1. Create a free project at [supabase.com](https://supabase.com).
2. In Supabase, open **SQL Editor**, paste all of `supabase/schema.sql`, and run it.
3. In **Project Settings → API**, copy the Project URL and the `anon` public key.
4. Copy `.env.example` to `.env.local` and fill in those two values.
5. `npm install` then `npm run dev`, and open http://localhost:3000.

Optional: in **Authentication → Providers → Email**, turn off "Confirm email" if you want people to be able to sign in right after creating an account.

## Deploy

Import this repo at [vercel.com](https://vercel.com) (Add New → Project), open the Environment Variables section on the Configure Project screen, add the same two variables, and click Deploy. Every push to `main` redeploys automatically; if you change a variable later, redeploy from the Deployments tab. Then add the Vercel URL under Supabase **Authentication → URL Configuration → Site URL**.

## RYVL RIVALS: club, squads and admins (migration 005)

Run `supabase/migrations/005_groups_ryvl.sql` in the Supabase SQL Editor. It's safe to run more than once.

- Everyone already in the app joins the club, **RYVL RIVALS**, and all existing courts and chat move into it.
- Two squads: **3.0 – 3.5** and **3.5 – 4.0**. Existing members are placed by their skill level (a 3.5 goes in both). Anyone with no skill level has no squad until an admin sets one in Members.
- Upcoming days that already had sign-ups start out combined, so nobody's spot moves. An admin can undo that from the Courts tab.

Then make yourself the owner (and admin) by running this once, with the email you sign in with:

```sql
insert into public.app_owners (user_id)
select id from auth.users where email = 'you@example.com'
on conflict do nothing;
```

How it works:

- Sign-ups are first come, first served by the server's clock. A court opens only when 4 people are on it, with no cap on courts.
- Each squad has its own list, waitlist and day chat. One sign-up per person per date across the club.
- 3.5 – 4.0 members can join 3.0 – 3.5 days as guests. Squad members always go ahead of guests, and a guest who gets pushed back to waiting gets an alert.
- Admins tap **Combine squads** on a day so both squads share one list and one day chat, or **Undo combine**, until 5:00am Denver time that morning. Everyone keeps their spot.
- New members join with the invite link (`/join/ABC123`), pick a squad, and an admin approves it in Members. Admins can also change anyone's squads and tap **Make admin**.
- Chat has a club-wide room for everyone, plus a chat for each squad.

## Admin pins and the About page (migration 006)

Run `supabase/migrations/006_pins_and_about.sql` in the Supabase SQL Editor after 005. It's safe to run more than once.

- In any chat (club, squad, day, or a combined day), an admin long-presses a message and taps **Pin to top**. It shows in a bar at the top of that chat for everyone who can see the chat, and stays until an admin taps **Unpin**.
- With several pins, the bar shows the newest and **All N** opens the full list. Tapping a pin scrolls to the message.
- The database checks for an admin, so members can see pins but can't pin or unpin. Pinning sends no alert.
- A new **About** tab shows what the club is, its rules and how the app works. Every member can read it. Admins tap **Edit**, change the text and tap **Save for everyone**; the database refuses edits from anyone else. The migration adds a first draft only when there's no About yet, so rerunning it keeps edits. In the text, `## ` starts a heading, `- ` starts a list item, and https:// links can be tapped.

## Stress-test fixes (also in migration 006)

- In/Out closes at 5:00am Denver time on each day, and past days can't change. The database refuses late changes and the Courts screen shows the day as locked.
- The server sets every chat message's time, and only real chats (club, squad, day) are allowed. Each chat alert, each "X dropped out" alert and each combine or split alert goes out once.
- Taking someone out of a squad takes them off that squad's upcoming lists. **Remove from club** (on a member, admins only) takes them off every upcoming list and clears their squads, so the old invite link needs a new squad approval. **New invite code** (Members, admins only) makes the old link stop working. The app owner can't be removed or lose admin.
- **Forgot password?** on the sign-in screen emails a reset link to `/reset-password`. In Supabase > Authentication > URL Configuration, add `https://YOUR-SITE/reset-password` to Redirect URLs (and make sure Site URL is the live address).
- If 005 is ever rerun after 006, rerun 006 too: 006 replaces some of 005's functions.

## Tests

`npm test` runs the unit tests (courts, squads, lineup, alerts, chat rooms) and runs migrations 005 and 006 twice in PGlite (Postgres inside Node) to prove a rerun is safe.
