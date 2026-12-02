import { COURT_SIZE } from "./config";
import type { DayRsvp } from "./types";

export const CLUB_TIME_ZONE = "America/Denver";
/** An admin can combine a day, or undo it, until this local time on that date. */
export const COMBINE_CUTOFF = "05:00";

export type Lineup = { courts: string[][]; waiting: string[] };

/** First come, first served: the first players in line fill full courts. */
export function onFullCourt(idsInOrder: string[], courtSize = COURT_SIZE): string[] {
  return idsInOrder.slice(0, Math.floor(idsInOrder.length / courtSize) * courtSize);
}

/** Everyone who is In, in line order: squad members by sign-up time, then guests by sign-up time. */
export function lineOrder(rows: DayRsvp[]): string[] {
  const byTime = (a: DayRsvp, b: DayRsvp) =>
    a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : a.user_id < b.user_id ? -1 : 1;
  const inRows = rows.filter((r) => r.status === "in");
  const members = inRows.filter((r) => !r.guest).sort(byTime);
  const guests = inRows.filter((r) => r.guest).sort(byTime);
  const seen = new Set<string>();
  return [...members, ...guests].map((r) => r.user_id).filter((id) => !seen.has(id) && seen.add(id));
}

/** Courts open only when full. Everyone else waits, in line order. No cap on courts. */
export function buildLineup(rows: DayRsvp[], opts: { courtSize?: number } = {}): Lineup {
  const size = opts.courtSize ?? COURT_SIZE;
  const line = lineOrder(rows);
  const playing = onFullCourt(line, size);
  const courts: string[][] = [];
  for (let i = 0; i < playing.length; i += size) courts.push(playing.slice(i, i + size));
  return { courts, waiting: line.slice(playing.length) };
}

/** Who moved from waiting onto a court, and who was on a court and is now waiting. */
export function lineupChanges(before: Lineup, after: Lineup): { movedUp: string[]; bumped: string[] } {
  const onBefore = new Set(before.courts.flat());
  const onAfter = new Set(after.courts.flat());
  const waitBefore = new Set(before.waiting);
  return {
    movedUp: after.courts.flat().filter((id) => waitBefore.has(id)),
    bumped: after.waiting.filter((id) => onBefore.has(id) && !onAfter.has(id)),
  };
}

/** The wall-clock date and time in Denver, as "YYYY-MM-DD HH:MM". */
export function clubWallClock(now: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: CLUB_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

/** True before 5:00am Denver time on the play date (handles daylight saving). */
export function canUndoCombine(playDate: string, now: Date): boolean {
  return clubWallClock(now) < `${playDate} ${COMBINE_CUTOFF}`;
}

/** In/Out closes at 5:00am Denver time on the play date, and past days stay closed. The database enforces the same rule. */
export function dayLocked(playDate: string, now: Date): boolean {
  return !canUndoCombine(playDate, now);
}

/** The lineup for one squad's list on one date. On a combined day both squads share one list, with no guests. */
export function dayLineup(rows: DayRsvp[], squadId: string, combined: boolean, courtSize = COURT_SIZE): Lineup {
  const list = combined ? rows.map((r) => ({ ...r, guest: false })) : rows.filter((r) => r.squad_id === squadId);
  return buildLineup(list, { courtSize });
}
