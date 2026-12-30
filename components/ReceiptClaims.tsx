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
  /** Who can pick items, and anyone who already has. */
  people: Person[];
  viewerId: string;
  payerId: string;
}) {
  // Taps show at once; the saved claims replace them when the server answers.
  const [claims, change] = useOptimistic(saved, apply);
  const [pending, startTransition] = useTransition();
  const [actingAs, setActingAs] = useState(viewerId);
  /** Items someone had only part of, which are typed in instead of tapped. */
  const [partial, setPartial] = useState<string[]>([]);
  const [error, setError] = useState("");

  const money = (minor: number) => formatMoney(minor, currency);
  const person = people.find((p) => p.user_id === actingAs) ?? people.find((p) => p.active) ?? people[0];
  const name = (id: string) => people.find((p) => p.user_id === id)?.name ?? "Someone";
  const active = people.filter((p) => p.active);
  const split = splitReceipt(items, claims, charges);
  const open = openItems(items, split);
  const self = person?.user_id === viewerId;
  const who = self ? "You" : person?.name;
  const share = split.people.find((p) => p.user_id === person?.user_id)?.total ?? 0;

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
    // Not a grid, so the share at the end can stick to the bottom of the screen.
    <div className="claims">
      <section className="form">
        <div className="head">
          <h2>{finished ? "Who had what" : self ? "What did you have?" : `What did ${person?.name ?? "everyone"} have?`}</h2>
          {!finished && people.length > 1 && (
            <label className="acting">
              <span className="muted">Picking for</span>
              <select value={person.user_id} onChange={(e) => setActingAs(e.target.value)}>
                {people.map((p) => (
                  <option key={p.user_id} value={p.user_id}>
                    {p.user_id === viewerId ? "Myself" : p.name}{p.active ? "" : " (left)"}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {!finished && (
          <p className="muted">
            {people.some((p) => p.user_id === viewerId)
              ? "If others pick the same thing, it’s split between you."
              : "You’re not in this one, so you won’t be charged. You can still help others pick."}
          </p>
        )}
        <ul className="picks">
          {items.map((item) => {
            const on = claims.filter((c) => c.item_id === item.id);
            const mine = Number(on.find((c) => c.user_id === person?.user_id)?.shares ?? 0);
            const left = split.left[item.id];
            const costs = claimCosts(item, on);
            const plain = item.quantity === 1 && on.every((c) => Number(c.shares) === 1);
            /** One dish is simply had or not, until someone says it was only part of it. */
            const tap = item.quantity === 1 && mine === 1 && !partial.includes(item.id);
            return (
              <li key={item.id} className="card pick" data-mine={!finished && mine > 0}>
                <div className="head">
                  <span className="grow">
                    {item.quantity > 1 && <span className="muted">{item.quantity} × </span>}
                    <strong>{item.name}</strong>
                  </span>
                  <span className="num">{money(item.amount)}</span>
                </div>
                <small>
                  {[...on].sort((a, b) => a.user_id.localeCompare(b.user_id)).map((c) => (
                    <span key={c.user_id} className="tag">
                      {name(c.user_id)}{plain ? "" : ` ${amountOf(c.shares)}`} · {money(costs.get(c.user_id) ?? 0)}
                    </span>
                  ))}
                  {left !== undefined && item.amount > 0 && (
                    <span className="tag open">{on.length ? `${amountOf(left)} left` : "Nobody yet"}</span>
                  )}
                </small>
                {!finished && person && (mine === 0 ? (
                  <div className="picking">
                    <button type="button" className="btn ghost" disabled={!person.active}
                      aria-label={`${who} had ${item.name}`} onClick={() => claim(item.id, [person.user_id], 1)}>
                      {self ? "I" : person.name} {on.length > 0 && left === undefined ? "shared" : "had"} this
                    </button>
                    {active.length > 1 && on.length === 0 && (
                      <button type="button" className="btn ghost" aria-label={`Share ${item.name} between everyone`}
                        onClick={() => claim(item.id, active.map((p) => p.user_id), everyoneShares(item, active.length))}>
                        Everyone
                      </button>
                    )}
                  </div>
                ) : tap ? (
                  <div className="picking">
                    <button type="button" className="btn had" aria-pressed aria-label={`${who} had ${item.name}`}
                      onClick={() => claim(item.id, [person.user_id], 0)}>
                      <span aria-hidden>✓</span> {who} had this
                    </button>
                    <button type="button" className="btn ghost" aria-label={`Only part of ${item.name}`}
                      onClick={() => setPartial([...partial, item.id])}>Only part</button>
                  </div>
                ) : (
                  <div className="head">
                    <strong>How many?{item.quantity === 1 && <small>Part of one is fine, like 1/2</small>}</strong>
                    <span className="stepper">
                      <button type="button" className="btn ghost sm" aria-label={`Less ${item.name}`}
                        onClick={() => {
                          setPartial(partial.filter((id) => id !== item.id));
                          claim(item.id, [person.user_id], Math.max(0, mine - 1));
                        }}>−</button>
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
                    </span>
                  </div>
                ))}
              </li>
            );
          })}
        </ul>
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      <section className="card">
        <h2>Each person’s share</h2>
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
                Not picked yet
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
        <p className="muted">Service charge, GST and discounts are shared by what each person had.</p>
      </section>

      {!finished && (
        <div className="card sharebar">
          <span className="grow">
            <small>{self || !person ? "Your" : `${person.name}’s`} share so far</small>
            <strong>{money(share)}</strong>
          </span>
          {open.length > 0 ? (
            <span className="neg" role="status">{open.length} {open.length === 1 ? "item" : "items"} still to pick</span>
          ) : pending ? (
            <button type="button" className="btn" disabled>Saving…</button>
          ) : (
            <ActionForm action={finishReceipt} submit="Finish and split" busy="Finishing…"
              values={{ receipt: receiptId, version: String(version) }}
              confirm="Is everything picked correctly? You can reopen the receipt later." />
          )}
        </div>
      )}
    </div>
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
