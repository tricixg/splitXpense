import type { Metadata } from "next";
import Link from "next/link";
import { ExpenseForm } from "@/components/ExpenseForm";
import { StayForm } from "@/components/StayForm";
import { loadGroup, nameOf } from "@/lib/groups";

export const metadata: Metadata = { title: "Add expense" };

export default async function NewExpensePage({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const isStay = (await searchParams).type === "stay";
  const { group, members, userId } = await loadGroup(id, `/expenses/new${isStay ? "?type=stay" : ""}`);
  const name = nameOf(members, userId);
  const Form = isStay ? StayForm : ExpenseForm;
  return (
    <>
      <Link href={`/groups/${id}`} className="back">← {group.name}</Link>
      <h1>Add expense</h1>
      <Form groupId={id} baseCurrency={group.currency} viewerId={userId}
        people={members.filter((m) => m.active).map((m) => ({ user_id: m.user_id, name: name(m.user_id) }))}
        tabs={
          <nav className="seg" aria-label="Kind of expense">
            <Link href={`/groups/${id}/expenses/new`} replace aria-current={isStay ? undefined : "page"}>Expense</Link>
            <Link href={`/groups/${id}/expenses/new?type=stay`} replace aria-current={isStay ? "page" : undefined}>Accommodation</Link>
          </nav>
        } />
    </>
  );
}
