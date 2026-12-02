import type { SupabaseClient } from "@supabase/supabase-js";

/** Is this person an admin of the club (or the app owner)? Server only. */
export async function isClubAdmin(admin: SupabaseClient, groupId: string, userId: string): Promise<boolean> {
  const [{ data: owner }, { data: row }] = await Promise.all([
    admin.from("app_owners").select("user_id").eq("user_id", userId).maybeSingle(),
    admin
      .from("group_members")
      .select("role")
      .eq("group_id", groupId)
      .eq("user_id", userId)
      .eq("status", "approved")
      .maybeSingle(),
  ]);
  return Boolean(owner) || row?.role === "admin";
}

/** Everyone who can approve new members: the club's admins and the app owner. */
export async function clubAdminIds(admin: SupabaseClient, groupId: string): Promise<string[]> {
  const [{ data: admins }, { data: owners }] = await Promise.all([
    admin.from("group_members").select("user_id").eq("group_id", groupId).eq("role", "admin").eq("status", "approved"),
    admin.from("app_owners").select("user_id"),
  ]);
  return [...new Set([...(admins ?? []), ...(owners ?? [])].map((r) => r.user_id as string))];
}

export const firstName = (full: string | null | undefined, fallback = "Someone") =>
  (full ?? "").trim().split(" ")[0] || fallback;
