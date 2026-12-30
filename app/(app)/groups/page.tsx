import type { Metadata } from "next";
import Link from "next/link";
import { openInvite } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { GroupList } from "@/components/GroupList";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { loadMyGroups } from "@/lib/groups";

export const metadata: Metadata = { title: "Groups" };

export default async function GroupsPage() {
  const { rows } = await loadMyGroups("/groups");
  const groups = rows.filter((g) => g.kind === "group");
  const single = rows.filter((g) => g.kind !== "group");

  return (
    <>
      <RefreshOnFocus />
      <div className="head">
        <h1>Groups</h1>
        <Link href="/groups/new" className="btn">Add group</Link>
      </div>

      {groups.length === 0 ? (
        <div className="card empty">
          <p className="huge" aria-hidden>🏝️</p>
          <h2>No groups yet</h2>
          <p className="muted">Add one for a trip, your flat or dinner, or join a friend’s below.</p>
        </div>
      ) : (
        <GroupList rows={groups} className="card list" />
      )}

      <section className="card">
        <h2>Join with a code</h2>
        <ActionForm action={openInvite} submit="Join" busy="Checking…" className="form inline">
          <label>
            <span className="muted">Enter a code or paste an invite link</span>
            <input name="code" placeholder="ABCD 2345" autoComplete="off" autoCapitalize="characters" required />
          </label>
        </ActionForm>
      </section>

      {single.length > 0 && (
        <>
          <h2>Without a group</h2>
          <GroupList rows={single} className="card list" />
        </>
      )}
    </>
  );
}
