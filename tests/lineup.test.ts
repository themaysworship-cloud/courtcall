import { describe, expect, it } from "vitest";
import { buildLineup, canUndoCombine, dayLineup, lineupChanges } from "@/lib/lineup";
import type { DayRsvp } from "@/lib/types";

const t0 = Date.parse("2026-12-01T20:00:00Z");
function row(id: string, minute: number, extra: Partial<DayRsvp> = {}): DayRsvp {
  return {
    play_date: "2026-12-03",
    user_id: id,
    status: "in",
    guest: false,
    updated_at: new Date(t0 + minute * 60_000).toISOString(),
    ...extra,
  };
}
const many = (n: number) => Array.from({ length: n }, (_, i) => row(`p${i + 1}`, i));
const ids = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `p${i + from}`);

describe("buildLineup: first come, first served, courts of 4", () => {
  it("4 players: 1 court, nobody waiting", () => {
    expect(buildLineup(many(4), {})).toEqual({ courts: [ids(4)], waiting: [] });
  });
  it("7 players: 1 court, 3 waiting", () => {
    expect(buildLineup(many(7), {})).toEqual({ courts: [ids(4)], waiting: ids(3, 5) });
  });
  it("8 players: 2 courts", () => {
    expect(buildLineup(many(8), {})).toEqual({ courts: [ids(4), ids(4, 5)], waiting: [] });
  });
  it("12 players: 3 courts", () => {
    const l = buildLineup(many(12), {});
    expect(l.courts).toHaveLength(3);
    expect(l.waiting).toEqual([]);
  });
  it("13 players: 3 courts and the 13th waiting", () => {
    const l = buildLineup(many(13), {});
    expect(l.courts).toHaveLength(3);
    expect(l.waiting).toEqual(["p13"]);
  });
  it("orders by the server's sign-up time, not by list order", () => {
    const rows = [row("late", 10), row("a", 1), row("b", 2), row("c", 3), row("d", 4)];
    expect(buildLineup(rows, {})).toEqual({ courts: [["a", "b", "c", "d"]], waiting: ["late"] });
  });
  it("ignores Out rows", () => {
    const rows = [...many(4), row("gone", 0, { status: "out" })];
    expect(buildLineup(rows, {})).toEqual({ courts: [ids(4)], waiting: [] });
  });
  it("puts squad members ahead of guests even when the guest signed up first", () => {
    const rows = [row("guest", 0, { guest: true }), row("a", 1), row("b", 2), row("c", 3), row("d", 4)];
    expect(buildLineup(rows, {})).toEqual({ courts: [["a", "b", "c", "d"]], waiting: ["guest"] });
  });
  it("respects a different court size", () => {
    expect(buildLineup(many(5), { courtSize: 2 })).toEqual({ courts: [ids(2), ids(2, 3)], waiting: ["p5"] });
  });
});

describe("lineupChanges", () => {
  it("a 3.0 – 3.5 member pushes a guest off the court (review case 3)", () => {
    const base = [row("guest", 0, { guest: true }), row("a", 1), row("b", 2), row("c", 3)];
    const before = buildLineup(base, {});
    expect(before.courts).toEqual([["a", "b", "c", "guest"]]);
    const after = buildLineup([...base, row("d", 9)], {});
    expect(after).toEqual({ courts: [["a", "b", "c", "d"]], waiting: ["guest"] });
    expect(lineupChanges(before, after)).toEqual({ movedUp: [], bumped: ["guest"] });
  });
  it("the 8th sign-up moves the 3 waiting players onto a new court", () => {
    const before = buildLineup(many(7), {});
    const after = buildLineup(many(8), {});
    expect(lineupChanges(before, after)).toEqual({ movedUp: ["p5", "p6", "p7"], bumped: [] });
  });
  it("a drop moves the first waiting player up and nobody else", () => {
    const before = buildLineup(many(5), {});
    const after = buildLineup(many(5).filter((r) => r.user_id !== "p2"), {});
    expect(lineupChanges(before, after)).toEqual({ movedUp: ["p5"], bumped: [] });
  });
  it("a drop that breaks a court sends its last players back to waiting", () => {
    const before = buildLineup(many(8), {});
    const after = buildLineup(many(8).filter((r) => r.user_id !== "p1"), {});
    expect(lineupChanges(before, after)).toEqual({ movedUp: [], bumped: ["p6", "p7", "p8"] });
  });
});

describe("canUndoCombine: until 5:00am Denver time on that date", () => {
  it("true at 4:59am and false at 5:00am (winter, MST)", () => {
    expect(canUndoCombine("2026-12-03", new Date("2026-12-03T11:59:00Z"))).toBe(true);
    expect(canUndoCombine("2026-12-03", new Date("2026-12-03T12:00:00Z"))).toBe(false);
  });
  it("true the evening before", () => {
    expect(canUndoCombine("2026-12-03", new Date("2026-12-03T03:00:00Z"))).toBe(true);
  });
  it("false the day after", () => {
    expect(canUndoCombine("2026-12-03", new Date("2026-12-04T09:00:00Z"))).toBe(false);
  });
  it("uses MDT on the day after clocks spring forward (Mar 15, 2027)", () => {
    expect(canUndoCombine("2027-03-15", new Date("2027-03-15T10:59:00Z"))).toBe(true);
    expect(canUndoCombine("2027-03-15", new Date("2027-03-15T11:00:00Z"))).toBe(false);
  });
  it("uses MST on the day after clocks fall back (Nov 2, 2026)", () => {
    expect(canUndoCombine("2026-11-02", new Date("2026-11-02T11:59:00Z"))).toBe(true);
    expect(canUndoCombine("2026-11-02", new Date("2026-11-02T12:00:00Z"))).toBe(false);
  });
});

describe("dayLineup: which rows count for a squad's list", () => {
  const rows = [
    row("a", 1, { squad_id: "sq-30" }),
    row("b", 2, { squad_id: "sq-35" }),
    row("g", 0, { squad_id: "sq-30", guest: true }),
    row("n", 3, { squad_id: null }),
    row("c", 4, { squad_id: "sq-30" }),
    row("d", 5, { squad_id: "sq-30" }),
    row("e", 6, { squad_id: "sq-35" }),
  ];
  it("a normal day only counts that squad's list, guests last", () => {
    expect(dayLineup(rows, "sq-30", false)).toEqual({ courts: [["a", "c", "d", "g"]], waiting: [] });
    expect(dayLineup(rows, "sq-35", false)).toEqual({ courts: [], waiting: ["b", "e"] });
  });
  it("a combined day is one list in sign-up order, with no guests", () => {
    expect(dayLineup(rows, "sq-30", true)).toEqual({ courts: [["g", "a", "b", "n"]], waiting: ["c", "d", "e"] });
  });
});
