import type { Metadata } from "next";
import Link from "next/link";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { StayNights } from "@/components/StayNights";
import { nameOf } from "@/lib/groups";
import { formatMoney } from "@/lib/money";
import { stayDay } from "@/lib/stay";
import { loadStay } from "@/lib/stays";

export const metadata: Metadata = { title: "Accommodation" };

export default async function StayPage({ params }: { params: Promise<{ id: string; expenseId: string }> }) {
  const { id, expenseId } = await params;
  const { group, members, userId, found } = await loadStay(id, expenseId);
  const name = nameOf(members, userId);
  const { stay, date, currency } = found;
  const staying = new Set(stay.guests.map((g) => g.user_id));
  return (
    <>
      <RefreshOnFocus />
      <Link href={`/groups/${id}`} className="back">← {group.name}</Link>
      <div className="head">
        <div>
          <h1>{found.description}</h1>
          <p className="muted">
            {stayDay(date, 0, { day: "numeric", month: "short" })} to{" "}
            {stayDay(date, stay.nights, { day: "numeric", month: "short", year: "numeric" })} · {name(found.paidBy)} paid {formatMoney(stay.total, currency)}
          </p>
        </div>
        <Link href={`/groups/${id}/stays/${expenseId}/edit`} className="btn ghost sm">Edit</Link>
      </div>
      <StayNights id={expenseId} stay={stay} currency={currency} date={date} viewerId={userId}
        people={members.filter((m) => m.active || staying.has(m.user_id))
          .map((m) => ({ user_id: m.user_id, name: name(m.user_id) }))} />
    </>
  );
}
