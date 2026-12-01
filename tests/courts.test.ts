import { describe, expect, it } from "vitest";
import { onFullCourt } from "@/lib/lineup";

const players = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

describe("onFullCourt: a court opens only when 4 people are on it", () => {
  it("7 players: 1 court of 4, 3 waiting", () => {
    expect(onFullCourt(players(7))).toEqual(["p1", "p2", "p3", "p4"]);
  });
  it("8 players: 2 courts", () => {
    expect(onFullCourt(players(8))).toHaveLength(8);
  });
  it("12 players: 3 courts", () => {
    expect(onFullCourt(players(12))).toHaveLength(12);
  });
  it("13 players: 3 courts and 1 waiting", () => {
    expect(onFullCourt(players(13))).toEqual(players(12));
  });
  it("3 players: no court yet", () => {
    expect(onFullCourt(players(3))).toEqual([]);
  });
});
