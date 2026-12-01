import { describe, expect, it } from "vitest";
import { canSignUp, pickSquad, squadsForSkill, viewableSquads } from "@/lib/squads";
import { S3035, S3540, SQUADS } from "./fixtures";

const slugs = (skill: string | null) => squadsForSkill(skill, SQUADS).map((s) => s.slug);

describe("squadsForSkill", () => {
  it("3.0 fits only 3.0 – 3.5", () => expect(slugs("3.0")).toEqual(["30-35"]));
  it("3.5 fits both", () => expect(slugs("3.5")).toEqual(["30-35", "35-40"]));
  it("4.0 fits only 3.5 – 4.0", () => expect(slugs("4.0")).toEqual(["35-40"]));
  it("no skill fits none", () => expect(slugs(null)).toEqual([]));
  it("an unknown skill fits none", () => expect(slugs("5.0")).toEqual([]));
});

describe("canSignUp", () => {
  it("a 3.0 – 3.5 member on a 3.0 – 3.5 day is ok and not a guest", () => {
    expect(canSignUp({ squad: S3035, mySquadIds: [S3035.id], squads: SQUADS, combined: false })).toEqual({ ok: true, guest: false });
  });
  it("a 3.5 – 4.0-only member on a 3.0 – 3.5 day is ok as a guest", () => {
    expect(canSignUp({ squad: S3035, mySquadIds: [S3540.id], squads: SQUADS, combined: false })).toEqual({ ok: true, guest: true });
  });
  it("a 3.0 – 3.5-only member on a 3.5 – 4.0 day is refused", () => {
    expect(canSignUp({ squad: S3540, mySquadIds: [S3035.id], squads: SQUADS, combined: false })).toEqual({
      ok: false,
      reason: "That day is for 3.5 – 4.0 players",
    });
  });
  it("a member of both squads is never a guest", () => {
    expect(canSignUp({ squad: S3035, mySquadIds: [S3035.id, S3540.id], squads: SQUADS, combined: false })).toEqual({ ok: true, guest: false });
  });
  it("anyone in either squad on a combined day is ok and not a guest", () => {
    expect(canSignUp({ squad: S3540, mySquadIds: [S3035.id], squads: SQUADS, combined: true })).toEqual({ ok: true, guest: false });
    expect(canSignUp({ squad: S3035, mySquadIds: [S3540.id], squads: SQUADS, combined: true })).toEqual({ ok: true, guest: false });
  });
  it("someone in no squad is refused", () => {
    const r = canSignUp({ squad: S3035, mySquadIds: [], squads: SQUADS, combined: true });
    expect(r.ok).toBe(false);
  });
});

describe("viewableSquads: the squad toggle", () => {
  const view = (ids: string[]) => viewableSquads(SQUADS, ids).map((v) => [v.squad.slug, v.asGuest]);
  it("3.0 – 3.5 only sees their squad", () => expect(view([S3035.id])).toEqual([["30-35", false]]));
  it("3.5 – 4.0 only also sees 3.0 – 3.5, as a guest", () =>
    expect(view([S3540.id])).toEqual([
      ["30-35", true],
      ["35-40", false],
    ]));
  it("both squads sees both, neither as a guest", () =>
    expect(view([S3035.id, S3540.id])).toEqual([
      ["30-35", false],
      ["35-40", false],
    ]));
  it("no squad sees nothing", () => expect(view([])).toEqual([]));
});

describe("pickSquad: which squad the week screen opens on", () => {
  const views = viewableSquads(SQUADS, [S3540.id]);
  it("the one I last looked at, if I can still see it", () => expect(pickSquad(views, S3035.id)?.slug).toBe("30-35"));
  it("otherwise my own squad, not the one I'd be a guest on", () => expect(pickSquad(views, "gone")?.slug).toBe("35-40"));
  it("nothing when I can see no squads", () => expect(pickSquad([], null)).toBeNull());
});
