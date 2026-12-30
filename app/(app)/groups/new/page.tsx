import type { Metadata } from "next";
import Link from "next/link";
import { createGroup } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { FriendChoices } from "@/components/InvitePeople";
import { EmojiPicker } from "@/components/EmojiPicker";
import { fetchFriends } from "@/lib/friends";
import { CURRENCIES } from "@/lib/money";
import { requireProfile } from "@/lib/session";

export const metadata: Metadata = { title: "New group" };

export default async function NewGroupPage() {
  await requireProfile("/groups/new");
  const { friend: friends } = await fetchFriends();
  return (
    <>
      <Link href="/groups" className="back">← Groups</Link>
      <h1>New group</h1>
      <div className="card">
        <ActionForm action={createGroup} submit="Create group" busy="Creating…" buttonClass="btn block">
          <label>
            Name
            <input name="name" maxLength={80} placeholder="Bali 2027" required autoFocus />
          </label>
          <EmojiPicker />
          <label>
            Base currency
            <select name="currency" defaultValue="SGD">
              {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <small className="muted">
              The group’s main currency. You can still add expenses in other currencies during the
              trip, and convert them to this one when you settle up. It can’t be changed later.
            </small>
          </label>
          {friends.length > 0 && (
            <fieldset>
              <legend>Add friends</legend>
              <FriendChoices friends={friends} />
            </fieldset>
          )}
        </ActionForm>
      </div>
    </>
  );
}
