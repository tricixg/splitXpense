import Link from "next/link";
import { Net } from "@/components/Net";
import type { GroupRow } from "@/lib/groups";

/** Groups with the viewer's balance in each. */
export function GroupList({ rows, className = "list" }: { rows: GroupRow[]; className?: string }) {
  return (
    <ul className={className}>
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
