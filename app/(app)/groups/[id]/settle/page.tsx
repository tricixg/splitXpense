import type { Metadata } from "next";
import Link from "next/link";
import { recordPayment } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { SettleUp } from "@/components/SettleUp";
import { isSettled, loadGroup, nameOf } from "@/lib/groups";
import { CURRENCIES } from "@/lib/money";
import { lastRates, transfersByCurrency } from "@/lib/settle";

export const metadata: Metadata = { title: "Record payment" };

export default async function SettlePage({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const { supabase, group, members, userId } = await loadGroup(id, "/settle");
  const name = nameOf(members, userId);
  const debts = transfersByCurrency(members, group.currency);
  const picked = debts.find((d) =>
    d.from === query.from && d.to === query.to && d.currency === query.currency);

  const [payments, conversions] = await Promise.all([
    supabase.from("settlements").select("currency, paid_currency, paid_rate, paid_on")
      .eq("group_id", id).not("paid_rate", "is", null)
      .order("paid_on", { ascending: false }).order("created_at", { ascending: false }).limit(50),
    supabase.from("conversions").select("from_currency, to_currency, rate, converted_on")
      .eq("group_id", id)
      .order("converted_on", { ascending: false }).order("created_at", { ascending: false }).limit(50),
  ]);
  if (payments.error) throw new Error(payments.error.message);
  if (conversions.error) throw new Error(conversions.error.message);
  const rates = lastRates([
    ...payments.data.map((p) => ({
      from: p.currency, to: p.paid_currency, rate: Number(p.paid_rate), date: p.paid_on,
    })),
    ...conversions.data.map((c) => ({
      from: c.from_currency, to: c.to_currency, rate: Number(c.rate), date: c.converted_on,
    })),
  ]);

  const people = members.filter((m) => m.active || !isSettled(m));
  const options = people.map((m) => (
    <option key={m.user_id} value={m.user_id}>{name(m.user_id)}</option>
  ));
  const hasForeign = debts.some((d) => d.currency !== group.currency);

  return (
    <>
      <Link href={`/groups/${id}`} className="back">← {group.name}</Link>
      <h1>Record payment</h1>
      <p className="muted">
        {debts.length > 0
          ? "Tick what was paid. Pay each other however you like; no money moves through SplitXpense."
          : "Everyone is settled up. You can still note a payment below."}
      </p>
      {debts.length > 0 && (
        <SettleUp groupId={id} base={group.currency} viewerId={userId} debts={debts} picked={picked}
          names={Object.fromEntries(members.map((m) => [m.user_id, name(m.user_id)]))} lastRates={rates} />
      )}

      <details className="card" open={debts.length === 0}>
        <summary className="mine"><h2>Record something else</h2><span className="num" /></summary>
        <ActionForm action={recordPayment} submit="Save payment" className="form finish"
          buttonClass="btn block" withId values={{ group: id }}>
          <div className="row2">
            <label>Who paid?<select name="from" defaultValue={userId}>{options}</select></label>
            <label>
              Who received it?
              <select name="to" defaultValue={people.find((m) => m.user_id !== userId)?.user_id}>{options}</select>
            </label>
          </div>
          <div className="row2">
            <label>
              Amount
              <input name="amount" className="amount" inputMode="decimal" autoComplete="off" placeholder="0.00" required />
            </label>
            <label>
              Currency
              <select name="currency" defaultValue={group.currency}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
          </div>
          <label>Date<DateInput name="date" /></label>
        </ActionForm>
      </details>

      {hasForeign && (
        <p className="muted">
          Want the whole group to settle in {group.currency}?{" "}
          <Link href={`/groups/${id}/convert`}>Convert everyone’s balances</Link>
        </p>
      )}
    </>
  );
}
