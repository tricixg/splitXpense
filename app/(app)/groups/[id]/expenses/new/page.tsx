import { notFound, redirect } from "next/navigation";
import { isUuid } from "@/lib/groups";

/** Where a group's expenses used to be added; kept for old links. */
export default async function NewGroupExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  redirect(`/expenses/new?group=${id}&from=${id}`);
}
