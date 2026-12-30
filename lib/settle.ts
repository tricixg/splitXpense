import { rateText } from "@/lib/money";

export type Transfer = { from: string; to: string; amount: number };

/**
 * Suggests payments that bring every balance to zero, using at most (people - 1) of them.
 * The person who owes most pays the person who is owed most, until nothing is left.
 */
export function suggestTransfers(balances: { user_id: string; net: number }[]): Transfer[] {
  const debtors = balances.filter((b) => b.net < 0).map((b) => ({ id: b.user_id, left: -b.net }));
  const creditors = balances.filter((b) => b.net > 0).map((b) => ({ id: b.user_id, left: b.net }));
  const largestFirst = (a: { id: string; left: number }, b: { id: string; left: number }) =>
    b.left - a.left || (a.id < b.id ? -1 : 1);

  const transfers: Transfer[] = [];
  while (debtors.length > 0 && creditors.length > 0) {
    debtors.sort(largestFirst);
    creditors.sort(largestFirst);
    const [debtor, creditor] = [debtors[0], creditors[0]];
    const amount = Math.min(debtor.left, creditor.left);
    transfers.push({ from: debtor.id, to: creditor.id, amount });
    debtor.left -= amount;
    creditor.left -= amount;
    if (debtor.left === 0) debtors.shift();
    if (creditor.left === 0) creditors.shift();
  }
  return transfers;
}

export type Rate = { rate: string; date: string };
export const rateKey = (from: string, to: string) => `${from}>${to}`;

/**
 * The newest rate used for each pair of currencies, to start from when paying in another one.
 * A rate used only the other way round is turned around.
 */
export function lastRates(used: { from: string; to: string; rate: number; date: string }[]): Record<string, Rate> {
  const rates: Record<string, Rate> = {};
  const newest = [...used].sort((a, b) => b.date.localeCompare(a.date));
  for (const { from, to, rate, date } of newest) rates[rateKey(from, to)] ??= { rate: rateText(rate), date };
  for (const { from, to, rate, date } of newest) {
    const inverse = rateText(Number((1 / rate).toPrecision(6)));
    if (Number(inverse) > 0) rates[rateKey(to, from)] ??= { rate: inverse, date };
  }
  return rates;
}

/** Suggested payments for each currency on its own, base currency first. */
export function transfersByCurrency(
  members: { user_id: string; nets: Record<string, number> }[],
  base: string
): (Transfer & { currency: string })[] {
  const currencies = [...new Set(members.flatMap((m) => Object.keys(m.nets)))]
    .sort((a, b) => (a === base ? -1 : b === base ? 1 : a.localeCompare(b)));
  return currencies.flatMap((currency) =>
    suggestTransfers(members.map((m) => ({ user_id: m.user_id, net: Number(m.nets[currency] ?? 0) })))
      .map((t) => ({ ...t, currency }))
  );
}
