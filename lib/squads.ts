import type { Squad, SquadSlug } from "./types";

/** Guests: members of the "from" squad may join the "host" squad's days (never the other way round). */
export const GUEST_RULE: { host: SquadSlug; from: SquadSlug } = { host: "30-35", from: "35-40" };

/** The squads a skill level fits (a 3.5 fits both). No skill fits none. */
export function squadsForSkill(skill: string | null | undefined, squads: Squad[]): Squad[] {
  if (!skill) return [];
  return squads.filter((s) => s.fits.includes(skill)).sort((a, b) => a.sort - b.sort);
}

export type SignUpCheck = { ok: true; guest: boolean } | { ok: false; reason: string };

/** Can I sign up on this squad's list? mySquadIds holds only squads I'm approved in. */
export function canSignUp(a: { squad: Squad; mySquadIds: string[]; squads: Squad[]; combined: boolean }): SignUpCheck {
  const { squad, mySquadIds, squads, combined } = a;
  if (mySquadIds.length === 0) return { ok: false, reason: "An admin needs to approve your squad first" };
  if (mySquadIds.includes(squad.id)) return { ok: true, guest: false };
  // A combined day is one list for everyone in either squad.
  if (combined) return { ok: true, guest: false };
  const from = squads.find((s) => s.slug === GUEST_RULE.from);
  if (squad.slug === GUEST_RULE.host && from && mySquadIds.includes(from.id)) return { ok: true, guest: true };
  return { ok: false, reason: `That day is for ${squad.name} players` };
}

export type SquadView = { squad: Squad; asGuest: boolean };

/** Squads I can look at on the week screen: my own, plus the guest squad for members of the other one. */
export function viewableSquads(squads: Squad[], mySquadIds: string[]): SquadView[] {
  const from = squads.find((s) => s.slug === GUEST_RULE.from);
  const canGuest = Boolean(from && mySquadIds.includes(from.id));
  return [...squads]
    .sort((a, b) => a.sort - b.sort)
    .filter((s) => mySquadIds.includes(s.id) || (canGuest && s.slug === GUEST_RULE.host))
    .map((s) => ({ squad: s, asGuest: !mySquadIds.includes(s.id) }));
}

/** The squad to show: the last one I looked at if I can still see it, else my first own squad. */
export function pickSquad(views: SquadView[], lastId: string | null): Squad | null {
  return (
    views.find((v) => v.squad.id === lastId)?.squad ?? views.find((v) => !v.asGuest)?.squad ?? views[0]?.squad ?? null
  );
}
