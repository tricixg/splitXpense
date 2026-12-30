import { rateText } from "@/lib/money";

export type Transfer = { from: string; to: string; amount: number };

type Balance = { user_id: string; net: number };

/** Finding the fewest payments doubles in work with each person, so bigger groups get a close guess. */
const MAX_EXACT = 16;

/**
 * Suggests the fewest payments that bring every balance to zero. People whose balances cancel out
 * among themselves settle on their own, and each such set needs one payment less than it has people.
 * With more than MAX_EXACT people left after pairing equal balances it may not be the fewest,
 * but it is never more than (people - 1).
 */
export function suggestTransfers(balances: Balance[]): Transfer[] {
  const open = balances.filter((b) => b.net !== 0).sort((a, b) => (a.user_id < b.user_id ? -1 : 1));

  // Someone who owes exactly what another is owed can always pay them without costing a payment elsewhere.
  const sets: Balance[][] = [];
  let rest: Balance[] = [];
  for (const b of open) {
    const match = rest.find((r) => r.net === -b.net);
    if (match) {
      sets.push([match, b]);
      rest = rest.filter((r) => r !== match);
    } else rest.push(b);
  }
  sets.push(...(rest.length <= MAX_EXACT ? cancellingSets(rest) : [rest]));
  return sets.flatMap(settleSet).sort((a, b) => b.amount - a.amount);
}

/** Splits people into as many sets as possible whose balances each add up to zero. */
function cancellingSets(people: Balance[]): Balance[][] {
  // Each bit of a mask is a person. most[mask] is how many cancelling sets fit in that selection.
  const size = 1 << people.length;
  const sum = new Float64Array(size);
  const most = new Uint8Array(size);
  const last = new Uint8Array(size);
  for (let mask = 1; mask < size; mask++) {
    let best = -1;
    for (let i = 0; i < people.length; i++) {
      if (!(mask & (1 << i))) continue;
      const without = mask ^ (1 << i);
      sum[mask] = sum[without] + people[i].net;
      if (most[without] > best) {
        best = most[without];
        last[mask] = i;
      }
    }
    most[mask] = best + (sum[mask] === 0 ? 1 : 0);
  }

  // Walk back from everyone, starting a new set each time those left cancel out.
  const sets: Balance[][] = [];
  for (let mask = size - 1; mask > 0; mask ^= 1 << last[mask]) {
    if (sum[mask] === 0 || sets.length === 0) sets.push([]);
    sets[sets.length - 1].push(people[last[mask]]);
  }
  return sets;
}

/** The person who owes most pays the person who is owed most, until nothing is left. */
function settleSet(balances: Balance[]): Transfer[] {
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
