import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { deleteConversion, deletePayment } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { AddFriends } from "@/components/AddFriends";
import { InviteCard } from "@/components/InviteCard";
import { Net } from "@/components/Net";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { ACCOMMODATION, categoryEmoji } from "@/lib/categories";
import { isSettled, loadGroup, nameOf } from "@/lib/groups";
import { balanceList, formatMoney } from "@/lib/money";
import { linkedReceipt } from "@/lib/receipts";
import { transfersByCurrency } from "@/lib/settle";
import { nightCount } from "@/lib/stay";
import { stayNights } from "@/lib/stays";

export const metadata: Metadata = { title: "Group" };

const PAGE = 30;
const MAX = 990; // Supabase returns at most 1,000 rows per request.

const day = (date: string) =>
  new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(date));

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
  const [expenses, payments, conversions, receipts] = await Promise.all([
    supabase.from("expenses")
      .select("id, description, category, amount, currency, paid_by, spent_on, created_at, expense_splits(user_id, amount), receipts(id), stays(nights)")
      .eq("group_id", id)
      .order("spent_on", { ascending: false }).order("created_at", { ascending: false }).order("id")
      .limit(show + 1),
    supabase.from("settlements")
      .select("id, from_user, to_user, amount, currency, paid_on, created_at")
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
  ]);
  if (expenses.error) throw new Error(expenses.error.message);
  if (payments.error) throw new Error(payments.error.message);
  if (conversions.error) throw new Error(conversions.error.message);
  if (receipts.error) throw new Error(receipts.error.message);
  const single = group.kind === "receipt";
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
      <RefreshOnFocus />
      <div className="head">
        <h1><span aria-hidden>{group.emoji}</span> {group.name}</h1>
        <Link href={`/groups/${id}/settings`} className="btn ghost">Settings</Link>
      </div>

      <section className="card summary">
        <Net nets={me.nets} currency={group.currency} />
        <div className="actions">
          {!single && <Link href={`/groups/${id}/expenses/new`} className="btn">Add expense</Link>}
          {!alone && <Link href={`/groups/${id}/settle`} className="btn ghost">Record payment</Link>}
        </div>
      </section>

      {alone && <AddFriends groupId={id} members={members} />}
      {alone && <InviteCard code={group.join_code} groupName={group.name} />}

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
                    <small>{day(r.spent_on)} · {name(r.paid_by)} paid · not in the balances yet</small>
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
              Some balances are in other currencies.{" "}
              <Link href={`/groups/${id}/convert`}>Convert them to {group.currency}</Link> to settle
              everything in one currency, or pay each currency separately.
            </p>
          )}
          <ul className="list">
            {transfers.map((t) => (
              <li key={`${t.currency}${t.from}${t.to}`} className="item">
                <span className="grow">
                  <strong>{name(t.from)}</strong> {t.from === userId ? "pay" : "pays"}{" "}
                  <strong>{t.to === userId ? "you" : name(t.to)}</strong>
                </span>
                <span className="num">{formatMoney(t.amount, t.currency)}</span>
                <Link className="btn ghost sm"
                  href={`/groups/${id}/settle?from=${t.from}&to=${t.to}&amount=${t.amount}&currency=${t.currency}`}>
                  Mark paid
                </Link>
              </li>
            ))}
          </ul>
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
                    <small>{day(item.date)} · 1 {item.from_currency} = {rate(item.rate)} {item.to_currency}</small>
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
                    <small>{day(item.date)}</small>
                  </span>
                  <span className="num">{formatMoney(item.amount, item.currency)}</span>
                  <ActionForm action={deletePayment} submit="Undo" busy="…" className="" buttonClass="btn ghost sm"
                    confirm="Delete this payment? Everyone’s balances will change back."
                    values={{ group: id, payment: item.id }} />
                </li>
              );
            }
            const share = item.expense_splits.find((s) => s.user_id === userId)?.amount ?? 0;
            const effect = (item.paid_by === userId ? item.amount : 0) - share;
            const receipt = linkedReceipt(item.receipts);
            const nights = stayNights(item.stays);
            const money = (minor: number) => formatMoney(minor, item.currency);
            return (
              <li key={item.id}>
                <Link href={receipt ? `/receipts/${receipt}` : `/groups/${id}/${nights ? "stays" : "expenses"}/${item.id}`} className="item">
                  <span className="avatar" aria-hidden>{nights ? ACCOMMODATION.emoji : categoryEmoji(item.category)}</span>
                  <span className="grow">
                    <strong>{item.description}</strong>
                    <small>{day(item.date)}{nights && ` · ${nightCount(nights)}`} · {name(item.paid_by)} paid {money(item.amount)}</small>
                  </span>
                  <span className={`net ${effect > 0 ? "pos" : effect < 0 ? "neg" : "muted"}`}>
                    <small>{effect > 0 ? "you lent" : effect < 0 ? "you borrowed" : "no change"}</small>
                    {effect !== 0 && money(Math.abs(effect))}
                  </span>
                </Link>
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

      {!alone && <AddFriends groupId={id} members={members} />}
      {!alone && <InviteCard code={group.join_code} groupName={group.name} />}
    </>
  );
}
