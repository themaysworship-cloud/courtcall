import { buildLineup, dayLineup, type Lineup } from "./lineup";
import type { DayRsvp } from "./types";

/** Lineups for one date: one per squad, or one shared list on a combined day (or before squads exist). */
export function courtState(rows: DayRsvp[], squadIds: string[], combined: boolean) {
  const lists = new Map<string, Lineup>();
  if (combined || squadIds.length === 0) lists.set("all", buildLineup(rows.map((x) => ({ ...x, guest: combined ? false : x.guest })), {}));
  else for (const id of squadIds) lists.set(id, dayLineup(rows, id, false));
  const onCourt = new Set([...lists.values()].flatMap((l) => l.courts.flat()));
  return { lists, onCourt };
}

/**
 * Compares who is on a court now with who has already been told (court_notices), and works out the alerts.
 * claim/release are the notice rows to add/remove. The person who tapped is never alerted about their own tap.
 */
export function planCourtAlerts(a: {
  rows: DayRsvp[];
  squadIds: string[];
  combined: boolean;
  told: Set<string>;
  actor: string;
}) {
  const { onCourt, lists } = courtState(a.rows, a.squadIds, a.combined);
  const stillIn = new Set(a.rows.filter((x) => x.status === "in").map((x) => x.user_id));
  const guests = new Set(a.combined ? [] : a.rows.filter((x) => x.status === "in" && x.guest).map((x) => x.user_id));
  const claim = [...onCourt].filter((id) => !a.told.has(id));
  const release = [...a.told].filter((id) => !onCourt.has(id));
  const notActor = (id: string) => id !== a.actor;
  // A guest still signed up who lost their spot: a squad member signed up and went ahead of them.
  const guestBumped = release.filter((id) => notActor(id) && stillIn.has(id) && guests.has(id));
  const courtBroke = release.filter((id) => notActor(id) && stillIn.has(id) && !guests.has(id));
  return { lists, onCourt, claim, release, madeCourt: claim.filter(notActor), guestBumped, courtBroke };
}
