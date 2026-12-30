import type { Metadata } from "next";
import Link from "next/link";
import { deleteGroup, removeMember, rotateCode, updateGroup } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { AddFriends } from "@/components/AddFriends";
import { EmojiPicker } from "@/components/EmojiPicker";
import { InviteCard } from "@/components/InviteCard";
import { loadGroup, nameOf } from "@/lib/groups";

export const metadata: Metadata = { title: "Settings" };

export default async function GroupSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { group, members, me, userId } = await loadGroup(id, "/settings");
  const name = nameOf(members, userId);
  const isOwner = me.role === "owner";
  // A receipt on its own takes its name from the receipt.
  const receipt = group.kind === "receipt";
  const noun = receipt ? "receipt" : "group";

  return (
    <>
      <Link href={`/groups/${id}`} className="back">← {group.name}</Link>
      <h1>{receipt ? "Receipt" : "Group"} settings</h1>

      {isOwner && !receipt && (
        <section className="card">
          <ActionForm action={updateGroup} submit="Save" values={{ group: id }}>
            <label>Name<input name="name" defaultValue={group.name} maxLength={80} required /></label>
            <EmojiPicker value={group.emoji} />
          </ActionForm>
        </section>
      )}

      <AddFriends groupId={id} members={members} />
      <InviteCard code={group.join_code} groupName={group.name} />
      {isOwner && (
        <ActionForm action={rotateCode} submit="Replace code and link" busy="Replacing…" buttonClass="btn ghost"
          confirm="Create a new code? The current code and link will stop working." values={{ group: id }} />
      )}

      <section className="card">
        <h2>People</h2>
        <ul className="list">
          {members.filter((m) => m.active).map((m) => (
            <li key={m.user_id} className="item">
              <span className="grow">{name(m.user_id)}{m.role === "owner" && <small>Owner</small>}</span>
              {isOwner && m.user_id !== userId && (
                <ActionForm action={removeMember} submit="Remove" busy="…" className="" buttonClass="btn ghost sm"
                  confirm={`Remove ${m.display_name} from the ${noun}?`} values={{ group: id, user: m.user_id }} />
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="card danger">
        <ActionForm action={removeMember} submit={`Leave ${noun}`} busy="Leaving…" buttonClass="btn del"
          confirm={`Leave this ${noun}?`} values={{ group: id, user: userId }} />
        {isOwner && (
          <ActionForm action={deleteGroup} submit={`Delete ${noun}`} busy="Deleting…" buttonClass="btn del"
            confirm={`Delete “${group.name}” ${receipt ? "and its payments" : "and all its expenses"} for everyone? This can’t be undone.`}
            values={{ group: id }} />
        )}
      </section>
    </>
  );
}
