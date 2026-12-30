import type { Metadata } from "next";
import Link from "next/link";
import { recordPayment } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { isSettled, loadGroup, nameOf } from "@/lib/groups";
import { CURRENCIES, isCurrency, toInput } from "@/lib/money";

export const metadata: Metadata = { title: "Record payment" };

export default async function SettlePage({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const { group, members, userId } = await loadGroup(id, "/settle");
  const name = nameOf(members, userId);
  const people = members.filter((m) => m.active || !isSettled(m));
  const find = (value: unknown) => people.find((m) => m.user_id === value)?.user_id;
  const from = find(query.from) ?? userId;
  const to = find(query.to) ?? people.find((m) => m.user_id !== from)?.user_id;
  const amount = Number(query.amount);
  const currency = typeof query.currency === "string" && isCurrency(query.currency)
    ? query.currency : group.currency;
  const options = people.map((m) => (
    <option key={m.user_id} value={m.user_id}>{name(m.user_id)}</option>
  ));

  return (
    <>
      <Link href={`/groups/${id}`} className="back">← {group.name}</Link>
      <h1>Record payment</h1>
      <p className="muted">Pay each other however you like, then note it here. No money moves through SplitXpense.</p>
      <div className="card">
        <ActionForm action={recordPayment} submit="Save payment" buttonClass="btn block" withId values={{ group: id }}>
          <div className="row2">
            <label>Who paid?<select name="from" defaultValue={from}>{options}</select></label>
            <label>Who received it?<select name="to" defaultValue={to}>{options}</select></label>
          </div>
          <div className="row2">
            <label>
              Amount
              <input name="amount" className="amount" inputMode="decimal" autoComplete="off" placeholder="0.00" required
                defaultValue={Number.isSafeInteger(amount) && amount > 0 ? toInput(amount, currency) : ""} />
            </label>
            <label>
              Currency
              <select name="currency" defaultValue={currency}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
          </div>
          <label>Date<DateInput name="date" /></label>
        </ActionForm>
      </div>
    </>
  );
}
