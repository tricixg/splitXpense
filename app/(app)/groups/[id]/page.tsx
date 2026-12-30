import type { Metadata } from "next";
import Link from "next/link";
import { deletePayment } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { InviteCard } from "@/components/InviteCard";
import { Net } from "@/components/Net";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { categoryEmoji } from "@/lib/categories";
import { loadGroup, nameOf } from "@/lib/groups";
import { formatMoney } from "@/lib/money";
import { suggestTransfers } from "@/lib/settle";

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
  const [expenses, payments] = await Promise.all([
    supabase.from("expenses")
      .select("id, description, category, amount, paid_by, spent_on, created_at, expense_splits(user_id, amount)")
      .eq("group_id", id)
      .order("spent_on", { ascending: false }).order("created_at", { ascending: false }).order("id")
      .limit(show + 1),
    supabase.from("settlements")
      .select("id, from_user, to_user, amount, paid_on, created_at")
      .eq("group_id", id)
      .order("paid_on", { ascending: false }).order("created_at", { ascending: false }).order("id")
      .limit(show + 1),
  ]);
  if (expenses.error) throw new Error(expenses.error.message);
  if (payments.error) throw new Error(payments.error.message);

  const feed = [
    ...expenses.data.map((e) => ({ kind: "expense" as const, date: e.spent_on as string, ...e })),
    ...payments.data.map((p) => ({ kind: "payment" as const, date: p.paid_on as string, ...p })),
  ].sort((a, b) =>
    `${b.date} ${b.created_at}`.localeCompare(`${a.date} ${a.created_at}`)
  );

  const money = (minor: number) => formatMoney(minor, group.currency);
  const name = nameOf(members, userId);
  const transfers = suggestTransfers(members);
  const verb = (m: { user_id: string; net: number }) =>
    `${m.net > 0 ? "get" : "owe"}${m.user_id === userId ? "" : "s"}${m.net > 0 ? " back" : ""}`;
  const alone = members.filter((m) => m.active).length === 1;

  return (
    <>
      <RefreshOnFocus />
      <div className="head">
        <h1><span aria-hidden>{group.emoji}</span> {group.name}</h1>
        <Link href={`/groups/${id}/settings`} className="btn ghost">Settings</Link>
      </div>

      <section className="card summary">
        <Net net={me.net} currency={group.currency} />
        <div className="actions">
          <Link href={`/groups/${id}/expenses/new`} className="btn">Add expense</Link>
          {!alone && <Link href={`/groups/${id}/settle`} className="btn ghost">Record payment</Link>}
        </div>
      </section>

      {alone && <InviteCard code={group.join_code} groupName={group.name} />}

      {transfers.length > 0 && (
        <section className="card">
          <h2>To settle up</h2>
          <ul className="list">
            {transfers.map((t) => (
              <li key={`${t.from}${t.to}`} className="item">
                <span className="grow">
                  <strong>{name(t.from)}</strong> {t.from === userId ? "pay" : "pays"}{" "}
                  <strong>{t.to === userId ? "you" : name(t.to)}</strong>
                </span>
                <span className="num">{money(t.amount)}</span>
                <Link className="btn ghost sm"
                  href={`/groups/${id}/settle?from=${t.from}&to=${t.to}&amount=${t.amount}`}>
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
            if (item.kind === "payment") {
              return (
                <li key={item.id} className="item">
                  <span className="avatar" aria-hidden>💸</span>
                  <span className="grow">
                    {name(item.from_user)} paid {item.to_user === userId ? "you" : name(item.to_user)}
                    <small>{day(item.date)}</small>
                  </span>
                  <span className="num">{money(item.amount)}</span>
                  <ActionForm action={deletePayment} submit="Undo" busy="…" className="" buttonClass="btn ghost sm"
                    confirm="Delete this payment? Everyone’s balances will change back."
                    values={{ group: id, payment: item.id }} />
                </li>
              );
            }
            const share = item.expense_splits.find((s) => s.user_id === userId)?.amount ?? 0;
            const effect = (item.paid_by === userId ? item.amount : 0) - share;
            return (
              <li key={item.id}>
                <Link href={`/groups/${id}/expenses/${item.id}`} className="item">
                  <span className="avatar" aria-hidden>{categoryEmoji(item.category)}</span>
                  <span className="grow">
                    <strong>{item.description}</strong>
                    <small>{day(item.date)} · {name(item.paid_by)} paid {money(item.amount)}</small>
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
          {members.filter((m) => m.active || m.net !== 0).map((m) => (
            <li key={m.user_id} className="item">
              <span className="grow">{name(m.user_id)}{!m.active && <small>left the group</small>}</span>
              <span className={`num ${m.net > 0 ? "pos" : m.net < 0 ? "neg" : "muted"}`}>
                {m.net === 0 ? "settled up" : `${verb(m)} ${money(Math.abs(m.net))}`}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {!alone && <InviteCard code={group.join_code} groupName={group.name} />}
    </>
  );
}
