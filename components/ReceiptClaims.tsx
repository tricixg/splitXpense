"use client";

import { useOptimistic, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { claimItem, finishReceipt } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { formatMoney } from "@/lib/money";
import {
  claimCosts, openItems, parseShares, splitReceipt, type Charges, type Claim, type ReceiptItem,
} from "@/lib/receipt";

type Person = { user_id: string; name: string; active: boolean };
type Change = { item: string; users: string[]; shares: number };

const apply = (claims: Claim[], { item, users, shares }: Change): Claim[] => [
  ...claims.filter((c) => c.item_id !== item || !users.includes(c.user_id)),
  ...(shares > 0 ? users.map((user_id) => ({ item_id: item, user_id, shares })) : []),
];
/** 0.5 → "0.5", 1.0000 → "1", 0.3333 → "0.33" */
const amountOf = (shares: number) => String(Number(Number(shares).toFixed(2)));

export function ReceiptClaims({
  receiptId, version, finished, currency, items, claims: saved, charges, people, viewerId, payerId,
}: {
  receiptId: string;
  version: number;
  finished: boolean;
  currency: string;
  items: ReceiptItem[];
  claims: Claim[];
  charges: Charges;
  people: Person[];
  viewerId: string;
  payerId: string;
}) {
  // Taps show at once; the saved claims replace them when the server answers.
  const [claims, change] = useOptimistic(saved, apply);
  const [pending, startTransition] = useTransition();
  const [actingAs, setActingAs] = useState(viewerId);
  const [error, setError] = useState("");

  const money = (minor: number) => formatMoney(minor, currency);
  const person = people.find((p) => p.user_id === actingAs) ?? people[0];
  const name = (id: string) => people.find((p) => p.user_id === id)?.name ?? "Someone";
  const active = people.filter((p) => p.active);
  const split = splitReceipt(items, claims, charges);
  const open = openItems(items, split);

  function claim(item: string, users: string[], shares: number) {
    setError("");
    startTransition(async () => {
      change({ item, users, shares });
      try {
        const result = await claimItem(receiptId, item, users, shares);
        if (result?.error) setError(result.error);
      } catch (e) {
        unstable_rethrow(e);
        setError("Could not reach the server. Check your connection and try again.");
      }
    });
  }

  return (
    <>
      <section className="card">
        <h2>{finished ? "Items" : "Claim what you had"}</h2>
        {!finished && (
          <>
            <p className="muted">
              Tap Claim on your items. If others claim the same one, it’s split between you. For part of an
              item, type how much you had, like 1/2 or 0.25. If that comes to more than there was, it’s shared in
              proportion.
            </p>
            {people.length > 1 && (
              <label className="acting">
                Claiming for
                <select value={person.user_id} onChange={(e) => setActingAs(e.target.value)}>
                  {people.map((p) => (
                    <option key={p.user_id} value={p.user_id}>{p.name}{p.active ? "" : " (left)"}</option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        <ul className="list">
          {items.map((item) => {
            const on = claims.filter((c) => c.item_id === item.id);
            const mine = Number(on.find((c) => c.user_id === person.user_id)?.shares ?? 0);
            const left = split.left[item.id];
            const costs = claimCosts(item, on);
            const plain = item.quantity === 1 && on.every((c) => Number(c.shares) === 1);
            return (
              <li key={item.id} className="claim">
                <div className="head">
                  <span className="grow">
                    {item.quantity > 1 && <span className="muted">{item.quantity} × </span>}
                    <strong>{item.name}</strong>
                  </span>
                  <span className="num">{money(item.amount)}</span>
                </div>
                <div className="head">
                  <small className="grow">
                    {[...on].sort((a, b) => a.user_id.localeCompare(b.user_id)).map((c) => (
                      <span key={c.user_id} className="tag">
                        {name(c.user_id)}{plain ? "" : ` ${amountOf(c.shares)}`}
                        {(on.length > 1 || left !== undefined) && ` · ${money(costs.get(c.user_id) ?? 0)}`}
                      </span>
                    ))}
                    {left !== undefined && item.amount > 0 && (
                      <span className="tag open">{on.length ? `${amountOf(left)} left` : "Not claimed"}</span>
                    )}
                  </small>
                  {!finished && (
                    <span className="stepper">
                      {mine === 0 ? (
                        <>
                          {active.length > 1 && on.length === 0 && (
                            <button type="button" className="btn ghost sm" aria-label={`Share ${item.name} between everyone`}
                              onClick={() => claim(item.id, active.map((p) => p.user_id), everyoneShares(item, active.length))}>
                              Everyone
                            </button>
                          )}
                          <button type="button" className="btn sm" disabled={!person.active}
                            aria-label={`Claim ${item.name}`} onClick={() => claim(item.id, [person.user_id], 1)}>
                            Claim
                          </button>
                        </>
                      ) : (
                        <>
                          <button type="button" className="btn ghost sm" aria-label={`Less ${item.name}`}
                            onClick={() => claim(item.id, [person.user_id], Math.max(0, mine - 1))}>−</button>
                          <input key={`${person.user_id} ${mine}`} defaultValue={amountOf(mine)} autoComplete="off"
                            aria-label={`How many ${item.name} ${person.name} had`} disabled={!person.active}
                            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                            onBlur={(e) => {
                              if (e.target.value === amountOf(mine)) return;
                              const shares = parseShares(e.target.value);
                              if (shares === null) {
                                e.target.value = amountOf(mine);
                                return setError("Type how much as a number or a fraction, like 2, 0.5 or 1/3");
                              }
                              claim(item.id, [person.user_id], shares);
                            }} />
                          <button type="button" className="btn ghost sm" aria-label={`More ${item.name}`}
                            disabled={!person.active || mine > 998}
                            onClick={() => claim(item.id, [person.user_id], mine + 1)}>+</button>
                        </>
                      )}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      <section className="card">
        <h2>{finished ? "Shares" : "Shares so far"}</h2>
        <ul className="list">
          {split.people.map((p) => (
            <li key={p.user_id}>
              <details>
                <summary className="item">
                  <span className="grow">
                    <strong>{name(p.user_id)}</strong>
                    {p.user_id === payerId && <small>paid the bill</small>}
                  </span>
                  <span className="num">{money(p.total)}</span>
                </summary>
                <Breakdown {...p} money={money} />
              </details>
            </li>
          ))}
          {open.length > 0 && (
            <li className="item">
              <span className="grow neg">
                Not claimed yet
                <small>{open.length} {open.length === 1 ? "item" : "items"}, with its part of the charges</small>
              </span>
              <span className="num neg">{money(split.unclaimed.total)}</span>
            </li>
          )}
          <li>
            <div className="item"><span className="grow"><strong>Total</strong></span><strong className="num">{money(split.total)}</strong></div>
            <Breakdown items={split.subtotal} {...charges} money={money} />
          </li>
        </ul>
        {!finished && (
          <div className="finish">
            {open.length > 0 ? (
              <p className="muted">When every item is claimed, you can finish the receipt and settle up.</p>
            ) : pending ? (
              <button type="button" className="btn block" disabled>Saving claims…</button>
            ) : (
              <ActionForm action={finishReceipt} submit="Finish and add to balances" busy="Finishing…"
                buttonClass="btn block" values={{ receipt: receiptId, version: String(version) }}
                confirm="Is everything claimed correctly? You can reopen the receipt later." />
            )}
          </div>
        )}
      </section>
    </>
  );
}

/** One each splits a single dish; for several of something, each person gets an equal part of all. */
function everyoneShares(item: ReceiptItem, people: number): number {
  return item.quantity <= people ? 1 : Number((item.quantity / people).toFixed(4));
}

function Breakdown({
  items, service, tax, discount, rounding, money,
}: { items: number; money: (minor: number) => string } & Charges) {
  const rows: [string, number][] = [
    ["Items", items], ["Service charge", service], ["GST / tax", tax], ["Discount", -discount], ["Rounding", rounding],
  ];
  return (
    <dl className="breakdown">
      {rows.filter(([label, amount]) => label === "Items" || amount !== 0).map(([label, amount]) => (
        <div key={label}><dt>{label}</dt><dd>{money(amount)}</dd></div>
      ))}
    </dl>
  );
}
