import { useEffect, useState } from "react";
import { addJoined, type Person } from "@/lib/people";
import { pollWhileVisible } from "@/lib/poll";
import { createClient } from "@/lib/supabase/client";

/**
 * The people in a form, kept up to date with who joins the group while it is open. Asks for the
 * members only: refreshing the page could reload it when the connection drops, losing what was typed.
 * Starts again when the group changes. Without a group there is nobody to look for.
 */
export function usePeople(groupId: string | undefined, initial: Person[]) {
  const [held, setHeld] = useState({ groupId, start: initial, people: initial });
  if (held.groupId !== groupId) setHeld({ groupId, start: initial, people: initial });
  useEffect(() => {
    if (!groupId) return;
    const supabase = createClient();
    const check = async () => {
      try {
        const { data } = await supabase.rpc("group_balances", { p_group: groupId });
        if (data) {
          setHeld((current) => {
            // An answer about the group before this one.
            if (current.groupId !== groupId) return current;
            const people = addJoined(current.people, data);
            return people === current.people ? current : { ...current, people };
          });
        }
      } catch {
        // Only a hint; the next check tries again.
      }
    };
    void check();
    return pollWhileVisible(check, 10);
  }, [groupId]);
  const { start, people } = held;
  const joined = people.filter((p) => !start.some((s) => s.user_id === p.user_id));
  return { people, joined };
}
