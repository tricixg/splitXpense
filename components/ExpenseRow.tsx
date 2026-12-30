import Link from "next/link";
import { ACCOMMODATION, categoryEmoji } from "@/lib/categories";
import { formatDay } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { linkedReceipt } from "@/lib/receipts";
import { nightCount } from "@/lib/stay";
import { stayNights } from "@/lib/stays";

/** The columns an ExpenseRow needs. */
export const EXPENSE_COLUMNS =
  "id, group_id, description, category, amount, currency, paid_by, spent_on, created_at, expense_splits(user_id, amount), receipts(id), stays(nights)";

type Expense = {
  id: string; group_id: string; description: string; category: string; amount: number; currency: string;
  paid_by: string; spent_on: string; expense_splits: { user_id: string; amount: number }[];
  receipts: unknown; stays: Parameters<typeof stayNights>[0];
};

/** One expense in an activity list, with what it changed for the viewer. */
export function ExpenseRow({ expense, viewerId, payer, groupName }: {
  expense: Expense;
  viewerId: string;
  payer: string;
  /** Shown where the list covers several groups. */
  groupName?: string;
}) {
  const share = expense.expense_splits.find((s) => s.user_id === viewerId)?.amount ?? 0;
  const effect = (expense.paid_by === viewerId ? expense.amount : 0) - share;
  const receipt = linkedReceipt(expense.receipts);
  const nights = stayNights(expense.stays);
  const money = (minor: number) => formatMoney(minor, expense.currency);
  return (
    <Link className="item"
      href={receipt ? `/receipts/${receipt}` : `/groups/${expense.group_id}/${nights ? "stays" : "expenses"}/${expense.id}`}>
      <span className="avatar" aria-hidden>{nights ? ACCOMMODATION.emoji : categoryEmoji(expense.category)}</span>
      <span className="grow">
        <strong>{expense.description}</strong>
        {groupName && <small>{groupName}</small>}
        <small>{formatDay(expense.spent_on)}{nights && ` · ${nightCount(nights)}`} · {payer} paid {money(expense.amount)}</small>
      </span>
      <span className={`net ${effect > 0 ? "pos" : effect < 0 ? "neg" : "muted"}`}>
        <small>{effect > 0 ? "you lent" : effect < 0 ? "you borrowed" : "no change"}</small>
        {effect !== 0 && money(Math.abs(effect))}
      </span>
    </Link>
  );
}
