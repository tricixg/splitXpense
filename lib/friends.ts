import "server-only";
import { cache } from "react";
import { getSession } from "@/lib/session";

export type Friend = { user_id: string; display_name: string };
type Status = "friend" | "sent" | "received";

/** The signed-in user's friends and the requests waiting either way, by name. */
export const fetchFriends = cache(async (): Promise<Record<Status, Friend[]>> => {
  const session = await getSession();
  if (!session) return { friend: [], sent: [], received: [] };
  const { data, error } = await session.supabase.rpc("my_friends");
  if (error) throw new Error(error.message);
  const rows = data as (Friend & { status: Status })[];
  const only = (status: Status) => rows.filter((r) => r.status === status);
  return { friend: only("friend"), sent: only("sent"), received: only("received") };
});
