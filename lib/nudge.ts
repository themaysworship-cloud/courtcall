import { clubWallClock } from "./lineup";
import { COURT_SIZE } from "./config";
import type { DayRsvp, SquadMember } from "./types";

/** With this many signed up, the court that still has open spots and how many it needs. */
export function courtNeed(count: number, size = COURT_SIZE): { court: number; need: number } {
  return { court: Math.floor(count / size) + 1, need: size - (count % size) };
}

/** "5–7am" -> "5am", "6:30–8am" -> "6:30am". */
export function startLabel(timeLabel: string): string {
  const [start, rest = ""] = timeLabel.split(/[–-]/);
  const suffix = /[ap]m$/i.test(start) ? "" : (rest.match(/[ap]m$/i)?.[0] ?? "");
  return `${start.trim()}${suffix}`;
}

/** "Court 2 needs 1 more for Thu 5am. Tap to join." */
export function nudgeText(a: { count: number; date: string; start: string }): string {
  const { court, need } = courtNeed(a.count);
  const day = new Date(`${a.date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  return `Court ${court} needs ${need} more for ${day} ${a.start}. Tap to join.`;
}

/** Where tapping the nudge goes: that day, on that list. */
export function nudgeUrl(a: { groupId: string; date: string; squadId: string | null }): string {
  return `/week?d=${a.date}${a.squadId ? `&s=${a.squadId}` : ""}&g=${a.groupId}`;
}

/**
 * Who can be nudged for this list: approved squad members (either squad on a combined day)
 * with no answer at all that day, never me.
 */
export function nudgeCandidates(a: {
  rows: DayRsvp[];
  squadMembers: SquadMember[];
  squadId: string;
  combined: boolean;
  myId: string;
}): string[] {
  const answered = new Set(a.rows.map((r) => r.user_id));
  const ids = new Set(
    a.squadMembers
      .filter((m) => m.status === "approved" && (a.combined || m.squad_id === a.squadId))
      .map((m) => m.user_id),
  );
  return [...ids].filter((id) => id !== a.myId && !answered.has(id)).sort();
}

/** Nudges reach today through this many days ahead (Denver). public.nudge() enforces the same limit. */
export const NUDGE_DAYS_AHEAD = 13;

/** True when a nudge can go out for this date: no further out than NUDGE_DAYS_AHEAD days from today in Denver. */
export function nudgeDateOpen(playDate: string, now: Date): boolean {
  const today = clubWallClock(now).slice(0, 10);
  const last = new Date(`${today}T12:00:00Z`);
  last.setUTCDate(last.getUTCDate() + NUDGE_DAYS_AHEAD);
  return playDate <= last.toISOString().slice(0, 10);
}
