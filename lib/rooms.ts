import { GUEST_RULE } from "./squads";
import type { Squad } from "./types";

/** A chat room: "general" (club), "squad" (a squad's own chat) or "day-YYYY-MM-DD". No squad means club-wide. */
export type RoomRef = { room: string; squadId: string | null };

/** The day chat for a squad's list, or the one shared chat on a combined day. */
export function dayRoom(date: string, squadId: string | null, combined: boolean): RoomRef {
  return { room: `day-${date}`, squadId: combined ? null : squadId };
}

export function chatHref(r: RoomRef): string {
  return `/chat?room=${encodeURIComponent(r.room)}${r.squadId ? `&squad=${encodeURIComponent(r.squadId)}` : ""}`;
}

export function roomTitle(r: RoomRef, squads: Squad[], clubName: string): string {
  const squad = squads.find((s) => s.id === r.squadId);
  if (r.room === "general") return clubName;
  if (r.room === "squad") return `${squad?.name ?? "Squad"} chat`;
  return squad ? squad.name : "Both squads";
}

/** Same rule as can_see_room in migration 005. mySquadIds holds approved squads only. */
export function canSeeRoom(squads: Squad[], mySquadIds: string[], r: RoomRef): boolean {
  if (!r.squadId) return true;
  if (mySquadIds.includes(r.squadId)) return true;
  const host = squads.find((s) => s.id === r.squadId);
  const from = squads.find((s) => s.slug === GUEST_RULE.from);
  return r.room.startsWith("day-") && host?.slug === GUEST_RULE.host && Boolean(from && mySquadIds.includes(from.id));
}
