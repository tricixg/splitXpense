import { useEffect, useState } from "react";
import { addJoined, type Person } from "@/lib/people";
import { pollWhileVisible } from "@/lib/poll";
import { createClient } from "@/lib/supabase/client";

/**
 * The people in a form, kept up to date with who joins the group while it is open. Asks for the
 * members only: refreshing the page could reload it when the connection drops, losing what was typed.
 */
export function usePeople(groupId: string, initial: Person[]) {
  const [start] = useState(initial);
  const [people, setPeople] = useState(initial);
  useEffect(() => {
    const supabase = createClient();
    const check = async () => {
      try {
        const { data } = await supabase.rpc("group_balances", { p_group: groupId });
        if (data) setPeople((current) => addJoined(current, data));
      } catch {
        // Only a hint; the next check tries again.
      }
    };
    void check();
    return pollWhileVisible(check, 10);
  }, [groupId]);
  const joined = people.filter((p) => !start.some((s) => s.user_id === p.user_id));
  return { people, joined };
}
