import { describe, expect, it } from "vitest";
import { chatAlertKey, dayChangeAlertKey, dropAlertKey } from "@/lib/alertKeys";

describe("alert keys: one alert per real change", () => {
  it("one chat alert per message", () => {
    expect(chatAlertKey(42)).toBe("chat:42");
  });
  it("one drop alert per Out, keyed by the time the server stamped that Out", () => {
    const a = dropAlertKey("g1", "2026-12-03", "u1", "2026-12-02T10:00:00.123+00:00");
    expect(a).toBe("drop:g1:2026-12-03:u1:2026-12-02T10:00:00.123+00:00");
    // Sending the same request again gives the same key, so it's refused.
    expect(dropAlertKey("g1", "2026-12-03", "u1", "2026-12-02T10:00:00.123+00:00")).toBe(a);
    // A new In then Out is a new change with a new server time.
    expect(dropAlertKey("g1", "2026-12-03", "u1", "2026-12-02T10:05:00+00:00")).not.toBe(a);
  });
  it("one combine or split alert per logged change", () => {
    expect(dayChangeAlertKey(7)).toBe("day-change:7");
  });
});
