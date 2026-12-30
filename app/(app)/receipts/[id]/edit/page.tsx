import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ReceiptForm } from "@/components/ReceiptForm";
import { nameOf } from "@/lib/groups";
import { toInput } from "@/lib/money";
import { chargeInput } from "@/lib/receipt";
import { loadReceipt } from "@/lib/receipts";

export const metadata: Metadata = { title: "Edit receipt" };

export default async function EditReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { receipt, items, group, members, userId } = await loadReceipt(id, "/edit");
  if (receipt.expense_id) redirect(`/receipts/${id}`);
  const name = nameOf(members, userId);
  const { currency } = receipt;
  return (
    <>
      <Link href={`/receipts/${id}`} className="back">← {receipt.title}</Link>
      <h1>Edit receipt</h1>
      <p className="muted">What people picked stays on the items they picked.</p>
      <ReceiptForm
        groupId={group.kind !== "group" ? undefined : group.id}
        baseCurrency={group.currency}
        viewerId={userId}
        scanning={false}
        people={members
          .filter((m) => m.active || m.user_id === receipt.paid_by)
          .map((m) => ({ user_id: m.user_id, name: name(m.user_id) }))}
        existing={{
          id,
          paidBy: receipt.paid_by,
          draft: {
            title: receipt.title,
            category: receipt.category,
            currency,
            date: receipt.spent_on,
            items: items.map((i) => ({
              id: i.id, name: i.name, quantity: String(i.quantity), amount: toInput(i.amount, currency),
            })),
            service: chargeInput(receipt.service, currency),
            tax: chargeInput(receipt.tax, currency),
            discount: chargeInput(receipt.discount, currency),
            rounding: chargeInput(receipt.rounding, currency),
          },
        }}
      />
    </>
  );
}
