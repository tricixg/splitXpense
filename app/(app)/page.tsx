import Link from "next/link";
import { openInvite } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { Net } from "@/components/Net";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { requireProfile } from "@/lib/session";

type GroupRow = {
  id: string; name: string; emoji: string; currency: string; member_count: number; nets: Record<string, number>;
};

export default async function HomePage() {
  const { supabase, displayName } = await requireProfile("/");
  const { data, error } = await supabase.rpc("my_groups");
  if (error) throw new Error(error.message);
  const groups = data as GroupRow[];

  return (
    <>
      <RefreshOnFocus />
      <div className="head">
        <h1>Hi, {displayName}</h1>
        <Link href="/groups/new" className="btn">New group</Link>
      </div>

      {groups.length === 0 ? (
        <div className="card empty">
          <p className="huge" aria-hidden>🧾</p>
          <h2>No groups yet</h2>
          <p className="muted">Start one for a trip, your flat or dinner, or join a friend’s below.</p>
        </div>
      ) : (
        <ul className="card list">
          {groups.map((g) => (
            <li key={g.id}>
              <Link href={`/groups/${g.id}`} className="item">
                <span className="avatar" aria-hidden>{g.emoji}</span>
                <span className="grow">
                  <strong>{g.name}</strong>
                  <small>{g.member_count} {g.member_count === 1 ? "person" : "people"}</small>
                </span>
                <Net nets={g.nets} currency={g.currency} />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="card">
        <h2>Join a group</h2>
        <ActionForm action={openInvite} submit="Join" busy="Checking…" className="form inline">
          <label>
            <span className="muted">Enter a group code or paste an invite link</span>
            <input name="code" placeholder="ABCD 2345" autoComplete="off" autoCapitalize="characters" required />
          </label>
        </ActionForm>
      </section>
    </>
  );
}
