import { describe, expect, it } from "vitest";
import { waitingAlertKey } from "@/lib/alertKeys";
import { nudgeDateOpen, NUDGE_DAYS_AHEAD } from "@/lib/nudge";
import { profileUpdate } from "@/lib/profileSave";

describe("waiting-for-approval alert: once per person per club per Denver day", () => {
  it("rejoining the same day gives the same key, so admins aren't alerted again", () => {
    const a = waitingAlertKey("g", "u", new Date("2026-12-02T15:00:00Z"));
    const b = waitingAlertKey("g", "u", new Date("2026-12-03T06:59:00Z")); // 11:59pm Denver, Dec 2
    expect(a).toBe(b);
    expect(a).toBe("waiting:g:u:2026-12-02");
  });
  it("a new Denver day, another club or another person is a new alert", () => {
    const a = waitingAlertKey("g", "u", new Date("2026-12-02T15:00:00Z"));
    expect(waitingAlertKey("g", "u", new Date("2026-12-03T07:01:00Z"))).not.toBe(a);
    expect(waitingAlertKey("h", "u", new Date("2026-12-02T15:00:00Z"))).not.toBe(a);
    expect(waitingAlertKey("g", "v", new Date("2026-12-02T15:00:00Z"))).not.toBe(a);
  });
});

describe("nudge window matches the database (today through 13 days ahead, Denver)", () => {
  const now = new Date("2026-12-02T15:00:00Z"); // Dec 2, 8am Denver
  it("allows the next two weeks", () => {
    expect(NUDGE_DAYS_AHEAD).toBe(13);
    expect(nudgeDateOpen("2026-12-03", now)).toBe(true);
    expect(nudgeDateOpen("2026-12-15", now)).toBe(true);
  });
  it("refuses further out", () => {
    expect(nudgeDateOpen("2026-12-16", now)).toBe(false);
    expect(nudgeDateOpen("2028-01-01", now)).toBe(false);
  });
});

describe("saving the profile never blanks a phone number it couldn't load", () => {
  const base = { fullName: " Amy ", skill: "3.0", bio: "" };
  it("leaves phone out when my_phone() failed and the box is blank", () => {
    const u = profileUpdate({ ...base, phone: "  ", phoneLoaded: false });
    expect(u).not.toHaveProperty("phone");
    expect(u).toEqual({ full_name: "Amy", skill_level: "3.0", bio: null });
  });
  it("saves a number typed in even if loading failed", () => {
    expect(profileUpdate({ ...base, phone: " 7195550102 ", phoneLoaded: false }).phone).toBe("7195550102");
  });
  it("saves the box as is when the phone loaded, including clearing it on purpose", () => {
    expect(profileUpdate({ ...base, phone: "", phoneLoaded: true }).phone).toBe("");
  });
});
