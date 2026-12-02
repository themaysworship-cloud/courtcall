import { describe, expect, it } from "vitest";
import { pinPreview, pinsForRoom, sortPins } from "@/lib/pins";
import type { Message, Pin } from "@/lib/types";

const pin = (message_id: number, pinned_at: string, room = "general", squad_id: string | null = null): Pin => ({
  message_id,
  group_id: "g",
  squad_id,
  room,
  pinned_by: "u1",
  pinned_at,
});

describe("sortPins", () => {
  it("puts the newest pin first", () => {
    const out = sortPins([pin(1, "2026-12-01T10:00:00Z"), pin(2, "2026-12-01T12:00:00Z"), pin(3, "2026-12-01T11:00:00Z")]);
    expect(out.map((p) => p.message_id)).toEqual([2, 3, 1]);
  });
  it("breaks a tie by the newer message", () => {
    const out = sortPins([pin(4, "2026-12-01T10:00:00Z"), pin(9, "2026-12-01T10:00:00Z")]);
    expect(out.map((p) => p.message_id)).toEqual([9, 4]);
  });
  it("doesn't change the list it was given", () => {
    const list = [pin(1, "2026-12-01T10:00:00Z"), pin(2, "2026-12-01T12:00:00Z")];
    sortPins(list);
    expect(list.map((p) => p.message_id)).toEqual([1, 2]);
  });
});

describe("pinsForRoom", () => {
  const list = [
    pin(1, "2026-12-01T10:00:00Z", "general", null),
    pin(2, "2026-12-01T11:00:00Z", "general", "sq-30"),
    pin(3, "2026-12-01T12:00:00Z", "day-2026-12-10", "sq-30"),
    pin(4, "2026-12-01T13:00:00Z", "general", null),
  ];
  it("keeps only the pins for this room and squad, newest first", () => {
    expect(pinsForRoom(list, { room: "general", squadId: null }).map((p) => p.message_id)).toEqual([4, 1]);
    expect(pinsForRoom(list, { room: "general", squadId: "sq-30" }).map((p) => p.message_id)).toEqual([2]);
    expect(pinsForRoom(list, { room: "day-2026-12-10", squadId: "sq-30" }).map((p) => p.message_id)).toEqual([3]);
    expect(pinsForRoom(list, { room: "day-2026-12-10", squadId: null })).toEqual([]);
  });
});

describe("pinPreview", () => {
  const m = (body: string, image_url: string | null = null): Message => ({
    id: 1,
    room: "general",
    user_id: "u",
    body,
    image_url,
    created_at: "2026-12-01T10:00:00Z",
  });
  it("shows the message text on one line", () => {
    expect(pinPreview(m("Courts are\nmoved to 6am"))).toBe("Courts are moved to 6am");
  });
  it("says Photo for a picture with no text", () => {
    expect(pinPreview(m("", "https://x/y.jpg"))).toBe("Photo");
  });
  it("adds Photo to a picture with text", () => {
    expect(pinPreview(m("Look", "https://x/y.jpg"))).toBe("Photo · Look");
  });
  it("says the message is loading when it isn't here yet", () => {
    expect(pinPreview(undefined)).toBe("Pinned message");
  });
});
