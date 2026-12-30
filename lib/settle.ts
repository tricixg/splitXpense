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
