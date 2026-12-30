import { balanceList, formatMoney } from "@/lib/money";

/**
 * Balances in words and colour, from the viewer's side: one line per currency, base first.
 */
export function Net({ nets, currency }: { nets: Record<string, number>; currency: string }) {
  const lines = balanceList(nets, currency);
  if (lines.length === 0) return <span className="net muted">settled up</span>;
  return (
    <span className="nets">
      {lines.map(([code, net]) => (
        <span key={code} className={`net ${net > 0 ? "pos" : "neg"}`}>
          <small>{net > 0 ? "you are owed" : "you owe"}</small>
          {formatMoney(Math.abs(net), code)}
        </span>
      ))}
    </span>
  );
}
