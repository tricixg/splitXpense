import Link from "next/link";
import { formatMoney } from "@/lib/money";
import type { Transfer } from "@/lib/settle";

/** Suggested payments, each with a button to record it. */
export function Transfers({ groupId, transfers, viewerId, name }: {
  groupId: string;
  transfers: (Transfer & { currency: string })[];
  viewerId: string;
  name: (id: string) => string;
}) {
  return (
    <ul className="list">
      {transfers.map((t) => (
        <li key={`${t.currency}${t.from}${t.to}`} className="item">
          <span className="grow">
            <strong>{name(t.from)}</strong> {t.from === viewerId ? "pay" : "pays"}{" "}
            <strong>{t.to === viewerId ? "you" : name(t.to)}</strong>
          </span>
          <span className="num">{formatMoney(t.amount, t.currency)}</span>
          <Link className="btn ghost sm"
            href={`/groups/${groupId}/settle?from=${t.from}&to=${t.to}&amount=${t.amount}&currency=${t.currency}`}>
            Mark paid
          </Link>
        </li>
      ))}
    </ul>
  );
}
