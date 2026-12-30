import { addFriendsToGroup } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { fetchFriends, type Friend } from "@/lib/friends";
import type { Member } from "@/lib/groups";

/** Checkboxes named "friend" for a form. */
export function FriendChoices({ friends }: { friends: Friend[] }) {
  return (
    <ul className="list">
      {friends.map((f) => (
        <li key={f.user_id}>
          <label className="option">
            <input type="checkbox" name="friend" value={f.user_id} />
            <span className="grow">{f.display_name}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

/** Puts friends in a group or receipt. Not shown when there is nobody left to add. */
export async function AddFriends({ groupId, members }: { groupId: string; members: Member[] }) {
  const inGroup = new Set(members.filter((m) => m.active).map((m) => m.user_id));
  const friends = (await fetchFriends()).filter((f) => !inGroup.has(f.user_id));
  if (friends.length === 0) return null;
  return (
    <section className="card">
      <h2>Add friends</h2>
      <ActionForm action={addFriendsToGroup} submit="Add" busy="Adding…" values={{ group: groupId }}>
        <FriendChoices friends={friends} />
      </ActionForm>
    </section>
  );
}
