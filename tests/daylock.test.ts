import { describe, expect, it } from "vitest";
import { dayLocked } from "@/lib/lineup";

describe("dayLocked: same rule as the database's day_locked", () => {
  it("open the evening before and until 4:59am Denver", () => {
    expect(dayLocked("2026-12-03", new Date("2026-12-03T05:00:00Z"))).toBe(false); // 10:00pm Dec 2 Denver
    expect(dayLocked("2026-12-03", new Date("2026-12-03T11:59:00Z"))).toBe(false); // 4:59am Denver
  });
  it("locked from 5:00am Denver on the day", () => {
    expect(dayLocked("2026-12-03", new Date("2026-12-03T12:00:00Z"))).toBe(true); // 5:00am Denver
    expect(dayLocked("2026-12-03", new Date("2026-12-03T18:00:00Z"))).toBe(true);
  });
  it("past days are locked", () => {
    expect(dayLocked("2026-12-01", new Date("2026-12-03T05:00:00Z"))).toBe(true);
  });
  it("handles summer time (5:00am Denver is 11:00 UTC)", () => {
    expect(dayLocked("2026-07-01", new Date("2026-07-01T10:59:00Z"))).toBe(false);
    expect(dayLocked("2026-07-01", new Date("2026-07-01T11:00:00Z"))).toBe(true);
  });
});
