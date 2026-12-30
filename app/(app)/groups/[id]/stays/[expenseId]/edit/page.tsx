import type { Metadata } from "next";
import Link from "next/link";
import { deleteExpense } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { StayForm } from "@/components/StayForm";
import { nameOf } from "@/lib/groups";
import { toInput } from "@/lib/money";
import { loadStay } from "@/lib/stays";

export const metadata: Metadata = { title: "Edit accommodation" };

export default async function EditStayPage({ params }: { params: Promise<{ id: string; expenseId: string }> }) {
  const { id, expenseId } = await params;
  const { group, members, userId, found } = await loadStay(id, expenseId, "/edit");
  const name = nameOf(members, userId);
  const { stay, currency } = found;
  const involved = new Set([found.paidBy, ...stay.guests.map((g) => g.user_id)]);
  return (
    <>
      <Link href={`/groups/${id}/stays/${expenseId}`} className="back">← {found.description}</Link>
      <h1>Edit accommodation</h1>
      <p className="muted">Added by {name(found.createdBy)}. Changes affect everyone’s balances.</p>
      <StayForm
        // Starts again from what is saved now if someone else changed it.
        key={found.version}
        groupId={id}
        baseCurrency={group.currency}
        viewerId={userId}
        people={members
          .filter((m) => m.active || involved.has(m.user_id))
          .map((m) => ({ user_id: m.user_id, name: name(m.user_id) }))}
        existing={{
          id: found.id,
          version: found.version,
          description: found.description,
          paidBy: found.paidBy,
          date: found.date,
          amount: toInput(stay.total, currency),
          currency,
          nights: stay.nights,
          split: stay.split,
          fee: stay.fee ? toInput(stay.fee, currency) : "",
          prices: stay.prices?.map((p) => toInput(p, currency)) ?? null,
          guests: stay.guests,
        }}
      />
      <ActionForm action={deleteExpense} submit="Delete accommodation" busy="Deleting…" buttonClass="btn del"
        confirm="Delete this accommodation for everyone?" values={{ group: id, expense: found.id }} />
    </>
  );
}
