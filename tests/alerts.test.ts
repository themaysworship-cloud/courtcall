import { describe, expect, it } from "vitest";
import { courtState, planCourtAlerts } from "@/lib/alerts";
import type { DayRsvp } from "@/lib/types";

const t0 = Date.parse("2026-12-01T20:00:00Z");
const r = (id: string, m: number, squad_id: string | null, extra: Partial<DayRsvp> = {}): DayRsvp => ({
  play_date: "2026-12-03",
  user_id: id,
  status: "in",
  guest: false,
  squad_id,
  updated_at: new Date(t0 + m * 60_000).toISOString(),
  ...extra,
});
const SQ = ["sq-30", "sq-35"];

describe("courtState: who is on a court across both squads' lists", () => {
  it("each squad fills its own courts on a normal day", () => {
    const rows = [r("a", 1, "sq-30"), r("b", 2, "sq-30"), r("c", 3, "sq-30"), r("x", 4, "sq-35"), r("d", 5, "sq-30")];
    const s = courtState(rows, SQ, false);
    expect([...s.onCourt].sort()).toEqual(["a", "b", "c", "d"]);
    expect(s.lists.get("sq-35")).toEqual({ courts: [], waiting: ["x"] });
  });
  it("a combined day is one list", () => {
    const rows = [r("a", 1, "sq-30"), r("b", 2, "sq-30"), r("c", 3, "sq-30"), r("x", 4, "sq-35")];
    expect([...courtState(rows, SQ, true).onCourt].sort()).toEqual(["a", "b", "c", "x"]);
  });
  it("rows with no squad on a non-combined day don't fill a squad's court", () => {
    const rows = [r("a", 1, "sq-30"), r("b", 2, "sq-30"), r("c", 3, "sq-30"), r("n", 4, null)];
    expect(courtState(rows, SQ, false).onCourt.size).toBe(0);
  });
  it("before squads exist, everyone shares one list", () => {
    const rows = [r("a", 1, null), r("b", 2, null), r("c", 3, null), r("d", 4, null)];
    expect(courtState(rows, [], false).onCourt.size).toBe(4);
  });
});

describe("planCourtAlerts", () => {
  it("tells new court players, but not the person who tapped", () => {
    const rows = [r("a", 1, "sq-30"), r("b", 2, "sq-30"), r("c", 3, "sq-30"), r("d", 4, "sq-30")];
    const p = planCourtAlerts({ rows, squadIds: SQ, combined: false, told: new Set(), actor: "d" });
    expect(p.claim.sort()).toEqual(["a", "b", "c", "d"]);
    expect(p.madeCourt.sort()).toEqual(["a", "b", "c"]);
  });
  it("a guest pushed off by a later squad member gets the guest alert (review case 3)", () => {
    const rows = [
      r("g", 0, "sq-30", { guest: true }),
      r("a", 1, "sq-30"),
      r("b", 2, "sq-30"),
      r("c", 3, "sq-30"),
      r("d", 9, "sq-30"),
    ];
    const p = planCourtAlerts({ rows, squadIds: SQ, combined: false, told: new Set(["g", "a", "b", "c"]), actor: "d" });
    expect(p.claim).toEqual(["d"]);
    expect(p.release).toEqual(["g"]);
    expect(p.guestBumped).toEqual(["g"]);
    expect(p.courtBroke).toEqual([]);
    expect(p.madeCourt).toEqual([]);
  });
  it("a drop that breaks a court tells the players still signed up", () => {
    const rows = [r("a", 1, "sq-30"), r("b", 2, "sq-30"), r("c", 3, "sq-30"), r("d", 4, "sq-30", { status: "out" })];
    const p = planCourtAlerts({ rows, squadIds: SQ, combined: false, told: new Set(["a", "b", "c", "d"]), actor: "d" });
    expect(p.release.sort()).toEqual(["a", "b", "c", "d"]);
    expect(p.courtBroke.sort()).toEqual(["a", "b", "c"]);
    expect(p.guestBumped).toEqual([]);
  });
});
