import { describe, expect, it } from "vitest";
import { courtNeed, nudgeCandidates, nudgeText, nudgeUrl, startLabel } from "@/lib/nudge";
import { membersForTab, memberTabs } from "@/lib/memberTabs";
import { dmAlertKey, dmPreview, inboxTime, lastSeenId, unreadCount, type DmThread } from "@/lib/dm";
import { clubAccess } from "@/lib/approval";
import type { DayRsvp, Squad, SquadMember } from "@/lib/types";

const squads: Squad[] = [
  { id: "s30", group_id: "g", slug: "30-35", name: "3.0 – 3.5", fits: ["3.0", "3.5"], sort: 1 },
  { id: "s40", group_id: "g", slug: "35-40", name: "3.5 – 4.0", fits: ["3.5", "4.0"], sort: 2 },
];
const sm: SquadMember[] = [
  { squad_id: "s30", user_id: "amy", status: "approved" },
  { squad_id: "s30", user_id: "cal", status: "approved" },
  { squad_id: "s40", user_id: "cal", status: "approved" },
  { squad_id: "s40", user_id: "dee", status: "approved" },
  { squad_id: "s30", user_id: "eve", status: "approved" },
  { squad_id: "s30", user_id: "nina", status: "pending" },
];
const row = (user_id: string, status: "in" | "out", squad_id = "s30"): DayRsvp => ({
  group_id: "g",
  squad_id,
  play_date: "2026-12-10",
  user_id,
  status,
  updated_at: "2026-12-09T10:00:00Z",
});

describe("nudges", () => {
  it("works out which court needs how many", () => {
    expect(courtNeed(0)).toEqual({ court: 1, need: 4 });
    expect(courtNeed(3)).toEqual({ court: 1, need: 1 });
    expect(courtNeed(4)).toEqual({ court: 2, need: 4 });
    expect(courtNeed(7)).toEqual({ court: 2, need: 1 });
  });

  it("writes the alert the way Colten described", () => {
    expect(nudgeText({ count: 7, date: "2026-12-10", start: "5am" })).toBe("Court 2 needs 1 more for Thu 5am. Tap to join.");
    expect(nudgeText({ count: 0, date: "2026-12-12", start: "5am" })).toBe("Court 1 needs 4 more for Sat 5am. Tap to join.");
    expect(startLabel("5–7am")).toBe("5am");
    expect(startLabel("6:30–8am")).toBe("6:30am");
  });

  it("opens that day on that list", () => {
    expect(nudgeUrl({ groupId: "g", date: "2026-12-10", squadId: "s30" })).toBe("/week?d=2026-12-10&s=s30&g=g");
  });

  it("lists that squad's approved members with no answer, not me, not people already in elsewhere", () => {
    const rows = [row("amy", "in"), row("dee", "in", "s40")];
    expect(nudgeCandidates({ rows, squadMembers: sm, squadId: "s30", combined: false, myId: "amy" })).toEqual(["cal", "eve"]);
    // Out means out: no nudge.
    expect(
      nudgeCandidates({ rows: [...rows, row("eve", "out")], squadMembers: sm, squadId: "s30", combined: false, myId: "amy" }),
    ).toEqual(["cal"]);
    // A combined day draws from both squads.
    expect(nudgeCandidates({ rows: [row("amy", "in")], squadMembers: sm, squadId: "s30", combined: true, myId: "amy" })).toEqual([
      "cal",
      "dee",
      "eve",
    ]);
  });
});

describe("members tabs", () => {
  const ids = ["amy", "cal", "dee", "eve"];
  it("has All and one tab per squad", () => {
    expect(memberTabs(squads).map((t) => t.label)).toEqual(["All", "3.0 – 3.5", "3.5 – 4.0"]);
  });
  it("people in both squads show in both; pending squad requests don't count", () => {
    expect(membersForTab(ids, sm, "all")).toEqual(ids);
    expect(membersForTab(ids, sm, "s30")).toEqual(["amy", "cal", "eve"]);
    expect(membersForTab(ids, sm, "s40")).toEqual(["cal", "dee"]);
    expect(membersForTab([...ids, "nina"], sm, "s30")).not.toContain("nina");
  });
});

describe("waiting for approval", () => {
  it("only approved clubs open the app; waiting clubs show the waiting screen", () => {
    expect(clubAccess([])).toBe("join");
    expect(clubAccess([{ status: "pending" }])).toBe("waiting");
    expect(clubAccess([{ status: "pending" }, { status: "approved" }])).toBe("in");
    // Before migration 007 there's no status: everyone is in.
    expect(clubAccess([{}])).toBe("in");
  });
});

describe("private messages", () => {
  const t = (o: Partial<DmThread>): DmThread => ({
    thread_id: "t",
    other_id: "cal",
    last_body: "hi",
    last_has_photo: false,
    last_sender: "cal",
    last_at: "2026-12-02T15:00:00Z",
    unread: false,
    muted: false,
    blocked: false,
    can_reply: true,
    other_read_at: "1970-01-01T00:00:00Z",
    ...o,
  });

  it("counts unread conversations, not lines", () => {
    expect(unreadCount([t({ unread: true }), t({ unread: true, thread_id: "u" }), t({})])).toBe(2);
  });

  it("previews the last line", () => {
    expect(dmPreview(t({}), "amy")).toBe("hi");
    expect(dmPreview(t({ last_sender: "amy", last_body: "see you" }), "amy")).toBe("You: see you");
    expect(dmPreview(t({ last_body: "", last_has_photo: true }), "amy")).toBe("📷 Photo");
    expect(dmPreview(t({ last_sender: "amy", last_body: "look", last_has_photo: true }), "amy")).toBe("You: 📷 look");
  });

  it("shows Seen under my last message once they've read it", () => {
    const msgs = [
      { id: 1, sender: "amy", created_at: "2026-12-02T15:00:00Z" },
      { id: 2, sender: "cal", created_at: "2026-12-02T15:01:00Z" },
      { id: 3, sender: "amy", created_at: "2026-12-02T15:02:00Z" },
    ];
    expect(lastSeenId(msgs, "amy", "2026-12-02T15:01:30Z")).toBeNull();
    expect(lastSeenId(msgs, "amy", "2026-12-02T15:02:00Z")).toBe(3);
    // Their reply came after mine: no Seen needed.
    expect(lastSeenId(msgs.slice(0, 2), "amy", "2026-12-02T15:05:00Z")).toBeNull();
  });

  it("one alert per conversation until they read it", () => {
    expect(dmAlertKey("t", "cal", "2026-12-02T15:00:00Z")).toBe("dm:t:cal:2026-12-02T15:00:00Z");
  });

  it("list times: today's time, Yesterday, weekday, then date", () => {
    const now = new Date("2026-12-02T20:00:00Z"); // Wed 1pm Denver
    expect(inboxTime("2026-12-02T15:05:00Z", now, "America/Denver")).toBe("8:05 AM");
    expect(inboxTime("2026-12-01T15:05:00Z", now, "America/Denver")).toBe("Yesterday");
    expect(inboxTime("2026-11-29T15:05:00Z", now, "America/Denver")).toBe("Sun");
    expect(inboxTime("2026-11-10T15:05:00Z", now, "America/Denver")).toBe("Nov 10");
  });
});
