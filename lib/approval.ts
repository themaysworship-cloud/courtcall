/** My club rows. status is missing before migration 007 runs, which means approved. */
export type MyClubRow = { status?: "approved" | "pending" | null };

/** join: no club yet. waiting: invited, an admin hasn't let me in. in: approved somewhere. */
export function clubAccess(rows: MyClubRow[]): "join" | "waiting" | "in" {
  if (rows.length === 0) return "join";
  return rows.some((r) => !r.status || r.status === "approved") ? "in" : "waiting";
}
