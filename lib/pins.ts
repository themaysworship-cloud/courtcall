import type { Message, Pin } from "./types";
import type { RoomRef } from "./rooms";

/** Newest pin first; a tie goes to the newer message. Returns a new list. */
export function sortPins(pins: Pin[]): Pin[] {
  return [...pins].sort((a, b) =>
    a.pinned_at === b.pinned_at ? b.message_id - a.message_id : a.pinned_at < b.pinned_at ? 1 : -1,
  );
}

/** The pins that belong to one chat room (room name plus squad, or no squad for club-wide), newest first. */
export function pinsForRoom(pins: Pin[], here: RoomRef): Pin[] {
  return sortPins(pins.filter((p) => p.room === here.room && (p.squad_id ?? null) === (here.squadId ?? null)));
}

/** One line of text for a pinned message in the pinned bar. */
export function pinPreview(m: Message | undefined): string {
  if (!m) return "Pinned message";
  const text = (m.body || "").replace(/\s+/g, " ").trim();
  if (m.image_url) return text ? `Photo · ${text}` : "Photo";
  return text || "Pinned message";
}
