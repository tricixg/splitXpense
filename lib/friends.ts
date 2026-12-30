import "server-only";
import { getSession } from "@/lib/session";

export type Friend = { user_id: string; display_name: string };

/** The signed-in user's friends, by name. */
export async function fetchFriends(): Promise<Friend[]> {
  const session = await getSession();
  if (!session) return [];
  const { data, error } = await session.supabase.rpc("my_friends");
  if (error) throw new Error(error.message);
  return data as Friend[];
}
