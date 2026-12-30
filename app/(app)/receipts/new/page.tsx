import { redirect } from "next/navigation";
import { isUuid } from "@/lib/groups";

/** Where receipts used to be added; kept for old links. */
export default async function NewReceiptPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { group } = await searchParams;
  redirect(`/expenses/new?how=receipt${isUuid(group) ? `&group=${group}` : ""}`);
}
