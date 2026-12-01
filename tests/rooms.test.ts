import { describe, expect, it } from "vitest";
import { canSeeRoom, chatHref, dayRoom, roomTitle } from "@/lib/rooms";
import { S3035, S3540, SQUADS } from "./fixtures";

describe("dayRoom", () => {
  it("a normal day has one chat per squad", () => {
    expect(dayRoom("2026-12-03", S3035.id, false)).toEqual({ room: "day-2026-12-03", squadId: S3035.id });
  });
  it("a combined day has one shared chat", () => {
    expect(dayRoom("2026-12-03", S3035.id, true)).toEqual({ room: "day-2026-12-03", squadId: null });
  });
});

describe("chatHref", () => {
  it("club chat", () => expect(chatHref({ room: "general", squadId: null })).toBe("/chat?room=general"));
  it("squad chat", () => expect(chatHref({ room: "squad", squadId: "sq-30" })).toBe("/chat?room=squad&squad=sq-30"));
});

describe("roomTitle", () => {
  it("club chat is the club name", () => expect(roomTitle({ room: "general", squadId: null }, SQUADS, "RYVL RIVALS")).toBe("RYVL RIVALS"));
  it("squad chat is the squad name", () =>
    expect(roomTitle({ room: "squad", squadId: S3540.id }, SQUADS, "RYVL RIVALS")).toBe("3.5 – 4.0 chat"));
});

describe("canSeeRoom: who gets to read (and be alerted about) a room", () => {
  const see = (mine: string[], room: string, squadId: string | null) => canSeeRoom(SQUADS, mine, { room, squadId });
  it("everyone sees club rooms", () => {
    expect(see([], "general", null)).toBe(true);
    expect(see([S3035.id], "day-2026-12-03", null)).toBe(true);
  });
  it("only a squad sees its squad chat", () => {
    expect(see([S3035.id], "squad", S3035.id)).toBe(true);
    expect(see([S3035.id], "squad", S3540.id)).toBe(false);
    expect(see([S3540.id], "squad", S3035.id)).toBe(false);
  });
  it("3.5 – 4.0 members see 3.0 – 3.5 day chats, since they can join as guests", () => {
    expect(see([S3540.id], "day-2026-12-03", S3035.id)).toBe(true);
    expect(see([S3035.id], "day-2026-12-03", S3540.id)).toBe(false);
  });
});
