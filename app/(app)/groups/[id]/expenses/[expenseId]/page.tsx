import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { deleteExpense, deleteGroup } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { ExpenseForm } from "@/components/ExpenseForm";
import { isUuid, loadGroup, nameOf } from "@/lib/groups";
import { toInput } from "@/lib/money";
import { linkedReceipt } from "@/lib/receipts";
import { stayNights } from "@/lib/stays";

export const metadata: Metadata = { title: "Edit expense" };

export default async function ExpensePage({
  params, searchParams,
}: {
  params: Promise<{ id: string; expenseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id, expenseId } = await params;
  if (!isUuid(expenseId)) notFound();
  const { supabase, group, members, me, userId } = await loadGroup(id, `/expenses/${expenseId}`);
  const { data: expense, error } = await supabase
    .from("expenses")
    .select("*, expense_splits(user_id, amount, weight), receipts(id), stays(nights), expense_places(user_id)")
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

  // An amount split without a group: equal places, or other shares once all of them are taken.
  const places = expense.expense_places as { user_id: string | null }[];
  const taken = places.filter((p) => p.user_id).length;
  const full = places.length > 0 && taken === places.length;
  const custom = full && (await searchParams).split === "custom";
  const single = group.kind !== "group";

  return (
    <>
      <Link href={`/groups/${id}`} className="back">← {group.name}</Link>
      <h1>Edit expense</h1>
      <p className="muted">Added by {name(expense.created_by)}. Changes affect everyone’s balances.</p>
      <ExpenseForm
        // Its own state for each of the two ways to edit.
        key={String(custom)}
        groupId={id}
        places={places.length > 0 && !custom ? { count: places.length, taken } : undefined}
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
      {full && !custom && (
        <p>
          <Link href={`/groups/${id}/expenses/${expenseId}?split=custom`}>Split by amounts, % or shares instead</Link>
        </p>
      )}
      {(!single || me.role === "owner") && (
        <ActionForm action={single ? deleteGroup : deleteExpense} submit="Delete expense" busy="Deleting…" buttonClass="btn del"
          confirm={`Delete this expense${single ? " and its payments" : ""} for everyone?${single ? " This can’t be undone." : ""}`}
          values={{ group: id, expense: expense.id }} />
      )}
    </>
  );
}
