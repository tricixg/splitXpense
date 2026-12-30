import type { Metadata } from "next";
import Link from "next/link";
import { ExpenseForm } from "@/components/ExpenseForm";
import { loadGroup, nameOf } from "@/lib/groups";

export const metadata: Metadata = { title: "Add expense" };

export default async function NewExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { group, members, userId } = await loadGroup(id, "/expenses/new");
  const name = nameOf(members, userId);
  return (
    <>
      <Link href={`/groups/${id}`} className="back">← {group.name}</Link>
      <h1>Add expense</h1>
      <ExpenseForm groupId={id} baseCurrency={group.currency} viewerId={userId}
        people={members.filter((m) => m.active).map((m) => ({ user_id: m.user_id, name: name(m.user_id) }))} />
    </>
  );
}
