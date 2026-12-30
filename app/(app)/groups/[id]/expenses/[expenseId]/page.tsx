import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { deleteExpense } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { ExpenseForm } from "@/components/ExpenseForm";
import { isUuid, loadGroup, nameOf } from "@/lib/groups";
import { toInput } from "@/lib/money";
import { linkedReceipt } from "@/lib/receipts";
import { stayNights } from "@/lib/stays";

export const metadata: Metadata = { title: "Edit expense" };

export default async function ExpensePage({
  params,
}: {
  params: Promise<{ id: string; expenseId: string }>;
}) {
  const { id, expenseId } = await params;
  if (!isUuid(expenseId)) notFound();
  const { supabase, group, members, userId } = await loadGroup(id, `/expenses/${expenseId}`);
  const { data: expense, error } = await supabase
    .from("expenses")
    .select("*, expense_splits(user_id, amount, weight), receipts(id), stays(nights)")
    .eq("id", expenseId).eq("group_id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!expense) notFound();
  // Shares from a receipt are changed on the receipt, so the two can't disagree.
  const receiptId = linkedReceipt(expense.receipts);
  if (receiptId) redirect(`/receipts/${receiptId}`);
  if (stayNights(expense.stays)) redirect(`/groups/${id}/stays/${expenseId}`);

  const name = nameOf(members, userId);
  const splits = expense.expense_splits as { user_id: string; amount: number; weight: number | null }[];
  const involved = new Set([expense.paid_by, ...splits.map((s) => s.user_id)]);

  return (
    <>
      <Link href={`/groups/${id}`} className="back">← {group.name}</Link>
      <h1>Edit expense</h1>
      <p className="muted">Added by {name(expense.created_by)}. Changes affect everyone’s balances.</p>
      <ExpenseForm
        groupId={id}
        baseCurrency={group.currency}
        viewerId={userId}
        people={members
          .filter((m) => m.active || involved.has(m.user_id))
          .map((m) => ({ user_id: m.user_id, name: name(m.user_id) }))}
        existing={{
          id: expense.id,
          description: expense.description,
          category: expense.category,
          amount: toInput(expense.amount, expense.currency),
          currency: expense.currency,
          paidBy: expense.paid_by,
          mode: expense.split_mode,
          date: expense.spent_on,
          inputs: Object.fromEntries(
            splits.map((s) => [
              s.user_id,
              expense.split_mode === "exact" ? toInput(s.amount, expense.currency) : String(s.weight ?? ""),
            ])
          ),
        }}
      />
      <ActionForm action={deleteExpense} submit="Delete expense" busy="Deleting…" buttonClass="btn del"
        confirm="Delete this expense for everyone?" values={{ group: id, expense: expense.id }} />
    </>
  );
}
