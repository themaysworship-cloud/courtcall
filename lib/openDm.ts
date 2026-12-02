import { supabase } from "./supabase";

/** Find or start the 1 on 1 conversation with someone. */
export async function openDm(userId: string): Promise<{ threadId: string } | { error: string }> {
  const { data, error } = await supabase.rpc("start_dm", { other: userId });
  if (error) return { error: error.message };
  return { threadId: data as string };
}
