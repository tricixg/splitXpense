import Link from "next/link";
import { addFriendsToGroup } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { PopupButton } from "@/components/PopupButton";
import { ShareCode } from "@/components/ShareCode";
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

/** Friends who aren't in yet, to tick and add. */
async function AddFriends({ group, members }: { group: { id: string }; members: Member[] }) {
  const inGroup = new Set(members.filter((m) => m.active).map((m) => m.user_id));
  const { friend: friends } = await fetchFriends();
  const others = friends.filter((f) => !inGroup.has(f.user_id));
  if (others.length > 0) {
    return (
      <ActionForm action={addFriendsToGroup} submit="Add" busy="Adding…" values={{ group: group.id }}>
        <FriendChoices friends={others} />
      </ActionForm>
    );
  }
  return friends.length > 0
    ? <p className="muted">All your friends are already in.</p>
    : <p className="muted">No friends yet. <Link href="/friends">Add friends</Link> to pick them here.</p>;
}

/** The code of a receipt or amount split on its own, shown while people still have to join. */
export function CodeCard({ group, members, name, note }: {
  group: { id: string; join_code: string };
  members: Member[];
  name: string;
  note: string;
}) {
  return (
    <section className="card form">
      <ShareCode plain code={group.join_code} path="/join" title="Send friends this code" button="Share link"
        note={note} text={`Join “${name}” on SplitXpense`} />
      <PopupButton label="Add friends from my list" title="Add friends" buttonClass="btn ghost">
        <AddFriends group={group} members={members} />
      </PopupButton>
    </section>
  );
}

/** One button for both ways to get people into a group or receipt: from your friends, or by code or link. */
export function InvitePeople({ group, members, name = group.name, note = "Share the link, or read out the code.", label = "Invite people", buttonClass }: {
  group: { id: string; name: string; join_code: string };
  members: Member[];
  /** What people are invited to, if not the group's name. */
  name?: string;
  /** Under the code's heading. */
  note?: string;
  /** On the button. */
  label?: string;
  buttonClass?: string;
}) {
  return (
    <PopupButton label={label} title="Invite people" buttonClass={buttonClass}>
      <section>
        <h3>From your friends</h3>
        <AddFriends group={group} members={members} />
      </section>
      <ShareCode plain code={group.join_code} path="/join" title="With a code or link" button="Share invite link"
        note={note} text={`Join “${name}” on SplitXpense`} />
    </PopupButton>
  );
}
