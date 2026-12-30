import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { deleteConversion, deletePayment } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { ExpenseRow, EXPENSE_COLUMNS } from "@/components/ExpenseRow";
import { CodeCard, InvitePeople } from "@/components/InvitePeople";
import { Net } from "@/components/Net";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { Transfers } from "@/components/Transfers";
import { formatDay } from "@/lib/dates";
import { isSettled, loadGroup, nameOf } from "@/lib/groups";
import { balanceList, formatMoney } from "@/lib/money";
import type { Place } from "@/lib/places";
import { transfersByCurrency } from "@/lib/settle";

export const metadata: Metadata = { title: "Group" };

const PAGE = 30;
const MAX = 990; // Supabase returns at most 1,000 rows per request.

export default async function GroupPage({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const { supabase, userId, group, members, me } = await loadGroup(id);
  const show = Math.min(MAX, Math.max(PAGE, Math.trunc(Number((await searchParams).show)) || PAGE));

  // The newest `show` of each kind always contain the newest `show` overall.
  const [expenses, payments, conversions, receipts, taken] = await Promise.all([
    supabase.from("expenses")
      .select(EXPENSE_COLUMNS)
      .eq("group_id", id)
      .order("spent_on", { ascending: false }).order("created_at", { ascending: false }).order("id")
      .limit(show + 1),
    supabase.from("settlements")
      .select("id, from_user, to_user, amount, currency, paid_amount, paid_currency, paid_rate, paid_on, created_at")
      .eq("group_id", id)
      .order("paid_on", { ascending: false }).order("created_at", { ascending: false }).order("id")
      .limit(show + 1),
    supabase.from("conversions")
      .select("id, from_currency, to_currency, rate, converted_on, created_at")
      .eq("group_id", id)
      .order("converted_on", { ascending: false }).order("created_at", { ascending: false }).order("id")
      .limit(show + 1),
    supabase.from("receipts").select("id, title, spent_on, paid_by")
      .eq("group_id", id).is("expense_id", null)
      .order("created_at", { ascending: false }).order("id"),
    // Only an amount split without a group has places.
    group.kind === "expense"
      ? supabase.from("expense_places").select("place, amount, user_id, expenses!inner(group_id, currency)")
        .eq("expenses.group_id", id).order("place")
      : { data: [], error: null },
  ]);
  if (expenses.error) throw new Error(expenses.error.message);
  if (payments.error) throw new Error(payments.error.message);
  if (conversions.error) throw new Error(conversions.error.message);
  if (receipts.error) throw new Error(receipts.error.message);
  if (taken.error) throw new Error(taken.error.message);
  const single = group.kind !== "group";
  const places = taken.data as Place[];
  const openPlaces = places.filter((p) => !p.user_id).length;
  const placeCurrency = expenses.data[0]?.currency ?? group.currency;
  if (single && receipts.data.length > 0) redirect(`/receipts/${receipts.data[0].id}`);

  const feed = [
    ...expenses.data.map((e) => ({ kind: "expense" as const, date: e.spent_on as string, ...e })),
    ...payments.data.map((p) => ({ kind: "payment" as const, date: p.paid_on as string, ...p })),
    ...conversions.data.map((c) => ({ kind: "conversion" as const, date: c.converted_on as string, ...c })),
  ].sort((a, b) =>
    `${b.date} ${b.created_at}`.localeCompare(`${a.date} ${a.created_at}`)
  );

  const name = nameOf(members, userId);
  const transfers = transfersByCurrency(members, group.currency);
  const hasForeign = members.some((m) =>
    Object.entries(m.nets).some(([c, net]) => c !== group.currency && Number(net) !== 0)
  );
  const verb = (userIdOf: string, net: number) =>
    `${net > 0 ? "get" : "owe"}${userIdOf === userId ? "" : "s"}${net > 0 ? " back" : ""}`;
  const rate = (value: number | string) => Number(value).toLocaleString("en-SG", { maximumFractionDigits: 10 });
  const alone = members.filter((m) => m.active).length === 1;

  return (
    <>
      <RefreshOnFocus seconds={10} />
      <Link href="/groups" className="back">← Groups</Link>
      <div className="head">
        <h1><span aria-hidden>{group.emoji}</span> {group.name}</h1>
        <div className="actions">
          {places.length === 0 && <InvitePeople group={group} members={members} buttonClass={alone ? "btn" : "btn ghost"} />}
          <Link href={`/groups/${id}/settings`} className="btn ghost">Settings</Link>
        </div>
      </div>

      {openPlaces > 0 && (
        <CodeCard group={group} members={members} name={group.name} note="Each friend who joins takes one place." />
      )}
      {places.length > 0 && (
        <section className="card">
          <h2>{places.length - openPlaces} of {places.length} joined</h2>
          <ul className="list">
            {places.map((p) => (
              <li key={p.place} className="item">
                <span className={p.user_id ? "grow" : "grow muted"}>{p.user_id ? name(p.user_id) : "Open place"}</span>
                <span className="num muted">{formatMoney(p.amount, placeCurrency)}</span>
              </li>
            ))}
          </ul>
          {openPlaces > 0 && <p className="muted">Until someone takes a place, its share stays with whoever paid.</p>}
          <p><Link href="/expenses/new">Add another expense</Link></p>
        </section>
      )}

      <section className="card summary">
        <Net nets={me.nets} currency={group.currency} />
        <div className="actions">
          {!single && <Link href={`/expenses/new?group=${id}&from=${id}`} className="btn">New expense</Link>}
          {transfers.length > 0 && <Link href={`/groups/${id}/settle`} className="btn ghost">Record payment</Link>}
        </div>
      </section>

      {receipts.data.length > 0 && (
        <section className="card">
          <h2>Receipts to claim</h2>
          <ul className="list">
            {receipts.data.map((r) => (
              <li key={r.id}>
                <Link href={`/receipts/${r.id}`} className="item">
                  <span className="avatar" aria-hidden>🧾</span>
                  <span className="grow">
                    <strong>{r.title}</strong>
                    <small>{formatDay(r.spent_on)} · {name(r.paid_by)} paid · not in the balances yet</small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {transfers.length > 0 && (
        <section className="card">
          <h2>To settle up</h2>
          {hasForeign && (
            <p className="muted">
              Some balances are in other currencies. When you record a payment you can pay each one as
              it is, or everything in one currency.
            </p>
          )}
          <Transfers groupId={id} transfers={transfers} viewerId={userId} name={name} />
        </section>
      )}

      <section className="card">
        <h2>Activity</h2>
        {feed.length === 0 && <p className="muted">Nothing yet. Add the first expense.</p>}
        <ul className="list">
          {feed.slice(0, show).map((item) => {
            if (item.kind === "conversion") {
              return (
                <li key={item.id} className="item">
                  <span className="avatar" aria-hidden>💱</span>
                  <span className="grow">
                    {item.from_currency} balances converted to {item.to_currency}
                    <small>{formatDay(item.date)} · 1 {item.from_currency} = {rate(item.rate)} {item.to_currency}</small>
                  </span>
                  <ActionForm action={deleteConversion} submit="Undo" busy="…" className="" buttonClass="btn ghost sm"
                    confirm={`Undo this conversion? Balances go back to ${item.from_currency}.`}
                    values={{ group: id, conversion: item.id }} />
                </li>
              );
            }
            if (item.kind === "payment") {
              return (
                <li key={item.id} className="item">
                  <span className="avatar" aria-hidden>💸</span>
                  <span className="grow">
                    {name(item.from_user)} paid {item.to_user === userId ? "you" : name(item.to_user)}
                    <small>
                      {formatDay(item.date)}
                      {item.paid_currency && ` · paid as ${formatMoney(item.paid_amount, item.paid_currency)}, 1 ${item.currency} = ${rate(item.paid_rate)} ${item.paid_currency}`}
                    </small>
                  </span>
                  <span className="num">{formatMoney(item.amount, item.currency)}</span>
                  <ActionForm action={deletePayment} submit="Undo" busy="…" className="" buttonClass="btn ghost sm"
                    confirm="Delete this payment? Everyone’s balances will change back."
                    values={{ group: id, payment: item.id }} />
                </li>
              );
            }
            return (
              <li key={item.id}>
                <ExpenseRow expense={item} viewerId={userId} payer={name(item.paid_by)} />
              </li>
            );
          })}
        </ul>
        {feed.length > show && show < MAX && (
          <Link href={`/groups/${id}?show=${show + PAGE}`} scroll={false} className="btn ghost block">Show more</Link>
        )}
      </section>

      <section className="card">
        <h2>Balances</h2>
        <ul className="list">
          {members.filter((m) => m.active || !isSettled(m)).map((m) => {
            const lines = balanceList(m.nets, group.currency);
            return (
              <li key={m.user_id} className="item">
                <span className="grow">{name(m.user_id)}{!m.active && <small>left the group</small>}</span>
                {lines.length === 0 ? (
                  <span className="num muted">settled up</span>
                ) : (
                  <span className="nets">
                    {lines.map(([currency, net]) => (
                      <span key={currency} className={`num ${net > 0 ? "pos" : "neg"}`}>
                        {verb(m.user_id, net)} {formatMoney(Math.abs(net), currency)}
                      </span>
                    ))}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
