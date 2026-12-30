import type { Metadata } from "next";
import Link from "next/link";
import { convertBalances } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { loadGroup, nameOf } from "@/lib/groups";
import { formatMoney } from "@/lib/money";

export const metadata: Metadata = { title: "Convert to base currency" };

export default async function ConvertPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { group, members, userId } = await loadGroup(id, "/convert");
  const name = nameOf(members, userId);
  const base = group.currency;
  const foreign = [...new Set(members.flatMap((m) =>
    Object.entries(m.nets).filter(([c, net]) => c !== base && Number(net) !== 0).map(([c]) => c)
  ))].sort();

  return (
    <>
      <Link href={`/groups/${id}`} className="back">← {group.name}</Link>
      <h1>Convert to {base}</h1>
      <p className="muted">
        Turn everyone’s balance in another currency into {base}, so the group can settle up in one
        currency. Use the rate you got, or today’s rate. You can undo it from the activity list.
      </p>
      {foreign.length === 0 && (
        <div className="card"><p className="muted">Every balance is already in {base}.</p></div>
      )}
      {foreign.map((currency) => {
        const owing = members
          .map((m) => ({ user_id: m.user_id, net: Number(m.nets[currency] ?? 0) }))
          .filter((m) => m.net !== 0);
        return (
          <section key={currency} className="card">
            <h2>{currency} balances</h2>
            <ul className="list">
              {owing.map((m) => (
                <li key={m.user_id} className="item">
                  <span className="grow">{name(m.user_id)}</span>
                  <span className={`num ${m.net > 0 ? "pos" : "neg"}`}>
                    {m.net > 0 ? "gets back" : "owes"} {formatMoney(Math.abs(m.net), currency)}
                  </span>
                </li>
              ))}
            </ul>
            <ActionForm action={convertBalances} submit={`Convert ${currency} to ${base}`} busy="Converting…"
              buttonClass="btn block" withId values={{ group: id, from: currency }}>
              <div className="row2">
                <label>
                  1 {currency} = how many {base}?
                  <input name="rate" className="amount" inputMode="decimal" autoComplete="off"
                    placeholder="0.00" required />
                </label>
                <label>Date<DateInput name="date" /></label>
              </div>
            </ActionForm>
          </section>
        );
      })}
    </>
  );
}
