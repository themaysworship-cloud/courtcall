import type { Squad, SquadMember } from "./types";

export type MemberTab = { id: string; label: string };

/** All, then one tab per squad. */
export function memberTabs(squads: Squad[]): MemberTab[] {
  return [{ id: "all", label: "All" }, ...[...squads].sort((a, b) => a.sort - b.sort).map((s) => ({ id: s.id, label: s.name }))];
}

/** The people on a tab, in the order given. Someone in both squads shows on both. */
export function membersForTab(ids: string[], squadMembers: SquadMember[], tab: string): string[] {
  if (tab === "all") return ids;
  const inSquad = new Set(squadMembers.filter((m) => m.squad_id === tab && m.status === "approved").map((m) => m.user_id));
  return ids.filter((id) => inSquad.has(id));
}
