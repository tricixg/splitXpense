import { formatMoney } from "@/lib/money";

/** A balance in words and colour, from the viewer's side. */
export function Net({ net, currency }: { net: number; currency: string }) {
  if (net === 0) return <span className="net muted">settled up</span>;
  return (
    <span className={`net ${net > 0 ? "pos" : "neg"}`}>
      <small>{net > 0 ? "you are owed" : "you owe"}</small>
      {formatMoney(Math.abs(net), currency)}
    </span>
  );
}
