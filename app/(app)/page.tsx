import Link from "next/link";
import { openInvite } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { Net } from "@/components/Net";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { requireProfile } from "@/lib/session";

type GroupRow = {
  id: string; name: string; emoji: string; currency: string; member_count: number; nets: Record<string, number>;
  kind: "group" | "receipt"; open_receipts: number;
};

export default async function HomePage() {
  const { supabase, displayName } = await requireProfile("/");
  const { data, error } = await supabase.rpc("my_groups");
  if (error) throw new Error(error.message);
  const rows = data as GroupRow[];
  const groups = rows.filter((g) => g.kind !== "receipt");
  const receipts = rows.filter((g) => g.kind === "receipt");

  return (
    <>
      <RefreshOnFocus />
      <div className="head">
        <h1>Hi, {displayName}</h1>
        <div className="actions">
          <Link href="/receipts/new" className="btn">Split a receipt</Link>
          <Link href="/groups/new" className="btn ghost">New group</Link>
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="card empty">
          <p className="huge" aria-hidden>🧾</p>
          <h2>No groups yet</h2>
          <p className="muted">Start one for a trip, your flat or dinner, or join a friend’s below.</p>
        </div>
      ) : (
        <GroupList rows={groups} />
      )}

      {receipts.length > 0 && (
        <>
          <h2>Receipts</h2>
          <GroupList rows={receipts} />
        </>
      )}

      <section className="card">
        <h2>Join a group or receipt</h2>
        <ActionForm action={openInvite} submit="Join" busy="Checking…" className="form inline">
          <label>
            <span className="muted">Enter a code or paste an invite link</span>
            <input name="code" placeholder="ABCD 2345" autoComplete="off" autoCapitalize="characters" required />
          </label>
        </ActionForm>
      </section>
    </>
  );
}

function GroupList({ rows }: { rows: GroupRow[] }) {
  return (
    <ul className="card list">
      {rows.map((g) => (
        <li key={g.id}>
          <Link href={`/groups/${g.id}`} className="item">
            <span className="avatar" aria-hidden>{g.emoji}</span>
            <span className="grow">
              <strong>{g.name}</strong>
              <small>{g.member_count} {g.member_count === 1 ? "person" : "people"}</small>
            </span>
            {g.kind === "receipt" && g.open_receipts > 0 ? (
              <span className="net muted">still open</span>
            ) : (
              <Net nets={g.nets} currency={g.currency} />
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
