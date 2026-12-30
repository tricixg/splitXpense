import Link from "next/link";
import { ExpenseRow, EXPENSE_COLUMNS } from "@/components/ExpenseRow";
import { GroupList } from "@/components/GroupList";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { formatDay } from "@/lib/dates";
import { loadMyGroups } from "@/lib/groups";
import { balanceList, formatMoney, totalBalances } from "@/lib/money";

const RECENT = 5;

export default async function HomePage() {
  const { supabase, userId, displayName, rows } = await loadMyGroups("/");
  if (rows.length === 0) {
    return (
      <>
        <RefreshOnFocus />
        <h1>Hi, {displayName}</h1>
        <div className="row2">
          <Total label="You are owed" amounts={{}} base="SGD" tone="pos" />
          <Total label="You owe" amounts={{}} base="SGD" tone="neg" />
        </div>
        <div className="dash">
          <div className="card empty">
            <p className="huge" aria-hidden>🧾</p>
            <h2>Nothing to split yet</h2>
            <p className="muted">Start a group for a trip, your flat or dinner, or split a single expense.</p>
            <div className="actions">
              <Link href="/expenses/new" className="btn">New expense</Link>
              <Link href="/groups/new" className="btn ghost">Add group</Link>
            </div>
            <Link href="/groups">I have an invite code</Link>
          </div>
          <section className="card">
            <h2>Recent activity</h2>
            <p className="muted">Nothing yet. Expenses and payments will show up here.</p>
          </section>
        </div>
      </>
    );
  }

  const ids = rows.map((g) => g.id);
  const [expenses, payments, receipts] = await Promise.all([
    supabase.from("expenses").select(EXPENSE_COLUMNS).in("group_id", ids)
      .order("spent_on", { ascending: false }).order("created_at", { ascending: false }).order("id")
      .limit(RECENT),
    supabase.from("settlements")
      .select("id, group_id, from_user, to_user, amount, currency, paid_on, created_at").in("group_id", ids)
      .order("paid_on", { ascending: false }).order("created_at", { ascending: false }).order("id")
      .limit(RECENT),
    supabase.from("receipts").select("id, group_id, title, spent_on, people")
      .in("group_id", ids).is("expense_id", null)
      .order("created_at", { ascending: false }).order("id"),
  ]);
  if (expenses.error) throw new Error(expenses.error.message);
  if (payments.error) throw new Error(payments.error.message);
  if (receipts.error) throw new Error(receipts.error.message);

  /** Receipts the viewer can pick items on. */
  const open = receipts.data.filter((r) => r.people === null || (r.people as string[]).includes(userId));

  const feed = [
    ...expenses.data.map((e) => ({ kind: "expense" as const, date: e.spent_on as string, ...e })),
    ...payments.data.map((p) => ({ kind: "payment" as const, date: p.paid_on as string, ...p })),
  ].sort((a, b) =>
    `${b.date} ${b.created_at}`.localeCompare(`${a.date} ${a.created_at}`)
  ).slice(0, RECENT);

  const people = new Set(feed.flatMap((i) => (i.kind === "expense" ? [i.paid_by] : [i.from_user, i.to_user])));
  people.delete(userId);
  const names = new Map<string, string>();
  if (people.size > 0) {
    const { data, error } = await supabase.from("profiles").select("id, display_name").in("id", [...people]);
    if (error) throw new Error(error.message);
    data.forEach((p) => names.set(p.id, p.display_name));
  }
  const name = (id: string) => (id === userId ? "You" : (names.get(id) ?? "Someone"));
  const groups = new Map(rows.map((g) => [g.id, g]));
  /** A receipt or amount split on its own has a group of its own, named after it. */
  const groupName = (id: string) => {
    const group = groups.get(id);
    return group?.kind === "group" ? group.name : undefined;
  };

  const base = rows[0].currency;
  const { owed, owing } = totalBalances(rows);
  const unsettled = rows.filter((g) => balanceList(g.nets, g.currency).length > 0);

  return (
    <>
      <RefreshOnFocus />
      <h1>Hi, {displayName}</h1>

      <div className="row2">
        <Total label="You are owed" amounts={owed} base={base} tone="pos" />
        <Total label="You owe" amounts={owing} base={base} tone="neg" />
      </div>

      <div className="dash">
        <div className="stack">
          {open.length > 0 && (
            <section className="card">
              <h2>Pick your items</h2>
              <ul className="list">
                {open.map((r) => (
                  <li key={r.id}>
                    <Link href={`/receipts/${r.id}`} className="item">
                      <span className="avatar" aria-hidden>🧾</span>
                      <span className="grow">
                        <strong>{r.title}</strong>
                        <small>{[groupName(r.group_id), formatDay(r.spent_on)].filter(Boolean).join(" · ")}</small>
                      </span>
                      <span className="muted" aria-hidden>›</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="card">
            <div className="head">
              <h2>To settle up</h2>
              <Link href="/groups">All groups</Link>
            </div>
            {unsettled.length === 0
              ? <p className="muted">You’re all settled up.</p>
              : <GroupList rows={unsettled} />}
          </section>
        </div>

        <section className="card">
          <h2>Recent activity</h2>
          {feed.length === 0 && <p className="muted">Nothing yet. Tap New expense to add the first one.</p>}
          <ul className="list">
            {feed.map((item) => (
              <li key={item.id}>
                {item.kind === "expense" ? (
                  <ExpenseRow expense={item} viewerId={userId} payer={name(item.paid_by)}
                    groupName={groupName(item.group_id)} />
                ) : (
                  <Link href={`/groups/${item.group_id}`} className="item">
                    <span className="avatar" aria-hidden>💸</span>
                    <span className="grow">
                      <strong>{name(item.from_user)} paid {item.to_user === userId ? "you" : name(item.to_user)}</strong>
                      <small>{[groupName(item.group_id), formatDay(item.date)].filter(Boolean).join(" · ")}</small>
                    </span>
                    <span className="num">{formatMoney(item.amount, item.currency)}</span>
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

/** One side of the balance: a line per currency, as they can't be added together. */
function Total({ label, amounts, base, tone }: {
  label: string; amounts: Record<string, number>; base: string; tone: "pos" | "neg";
}) {
  const lines = balanceList(amounts, base);
  return (
    <section className="card total-card">
      <h2>{label}</h2>
      {lines.length === 0 && <p className="muted">{formatMoney(0, base)}</p>}
      {lines.map(([currency, amount]) => <p key={currency} className={tone}>{formatMoney(amount, currency)}</p>)}
    </section>
  );
}
