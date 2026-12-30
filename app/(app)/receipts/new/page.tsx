import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ReceiptForm } from "@/components/ReceiptForm";
import { loadGroup, nameOf } from "@/lib/groups";
import { canScan } from "@/lib/scan";
import { requireProfile } from "@/lib/session";

export const metadata: Metadata = { title: "Split a receipt" };
/** Reading a photo of a long receipt can take most of a minute. */
export const maxDuration = 60;

export default async function NewReceiptPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { group: groupId } = await searchParams;
  if (typeof groupId !== "string") {
    const { userId } = await requireProfile("/receipts/new");
    return (
      <>
        <Link href="/" className="back wide-only">← Home</Link>
        <h1>Split a receipt</h1>
        <p className="muted">
          No group needed. You’ll get a code and a link, and friends who join can claim what they had.
        </p>
        <ReceiptForm baseCurrency="SGD" viewerId={userId} people={[{ user_id: userId, name: "You" }]}
          scanning={canScan()} />
      </>
    );
  }
  const { group, members, userId } = await loadGroup(groupId);
  if (group.kind === "receipt") redirect("/receipts/new");
  const name = nameOf(members, userId);
  return (
    <>
      <Link href={`/groups/${group.id}/expenses/new`} className="back">← Add expense</Link>
      <h1>Split a receipt</h1>
      <ReceiptForm groupId={group.id} baseCurrency={group.currency} viewerId={userId} scanning={canScan()}
        people={members.filter((m) => m.active).map((m) => ({ user_id: m.user_id, name: name(m.user_id) }))} />
    </>
  );
}
