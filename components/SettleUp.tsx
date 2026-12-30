"use client";

import { useRef, useState } from "react";
import { recordPayments, type PaymentDraft } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { formatDay } from "@/lib/dates";
import { balanceList, convertAmount, formatMoney, parseAmount, parseRate, toInput } from "@/lib/money";
import { rateKey, type Rate, type Transfer } from "@/lib/settle";

type Debt = Transfer & { currency: string };
type View = "pay" | "paid" | "others";

const keyOf = (d: Debt) => `${d.from}:${d.to}:${d.currency}`;
const LABELS: Record<View, string> = { pay: "You pay", paid: "You’re paid", others: "Others" };

/**
 * Everything there is to settle, filled in: tick what was paid. Picking one currency shows what it
 * all comes to at the rates entered, before anything is saved.
 */
export function SettleUp({ groupId, base, viewerId, names, debts, lastRates, picked }: {
  groupId: string;
  base: string;
  viewerId: string;
  names: Record<string, string>;
  debts: Debt[];
  lastRates: Record<string, Rate>;
  /** The debt whose "Mark paid" was pressed; it starts ticked. */
  picked?: Debt;
}) {
  const viewOf = (d: Debt): View => (d.from === viewerId ? "pay" : d.to === viewerId ? "paid" : "others");
  const views = (["pay", "paid", "others"] as const).filter((v) => debts.some((d) => viewOf(d) === v));
  const [view, setView] = useState<View>(picked ? viewOf(picked) : views[0]);
  const shown = debts.filter((d) => viewOf(d) === view);

  const [ticked, setTicked] = useState<string[]>(() =>
    picked ? [keyOf(picked)] : shown.length === 1 ? [keyOf(shown[0])] : []);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  /** The one currency everything is paid in, or null to pay each debt as it is. */
  const [chosen, setChosen] = useState<string | null>(null);
  const [rates, setRates] = useState<Record<string, string>>({});
  const ids = useRef(new Map<string, string>());

  const currencies = [...new Set(shown.map((d) => d.currency))];
  const targets = [...new Set([base, ...currencies])];
  const canConvert = currencies.some((c) => c !== base);
  const payIn = canConvert && chosen && targets.includes(chosen) ? chosen : null;
  const foreign = payIn ? currencies.filter((c) => c !== payIn) : [];
  const typedRate = (c: string) => rates[rateKey(c, payIn!)] ?? lastRates[rateKey(c, payIn!)]?.rate ?? "";

  /** What a debt comes to in the chosen currency; null while its rate is missing. */
  const inPayIn = (amount: number, currency: string) => {
    if (!payIn || currency === payIn) return amount;
    const rate = parseRate(typedRate(currency));
    return rate ? convertAmount(amount, currency, payIn, rate) : null;
  };
  const typedAmount = (d: Debt) => amounts[keyOf(d)] ?? toInput(d.amount, d.currency);
  const amountOf = (d: Debt) => parseAmount(typedAmount(d), d.currency);
  const isOn = (d: Debt) => ticked.includes(keyOf(d));
  const toggle = (list: Debt[], on: boolean) => {
    const keys = list.map(keyOf);
    setTicked((old) => [...old.filter((k) => !keys.includes(k)), ...(on ? keys : [])]);
  };

  const pairs = [...new Set(shown.map((d) => `${d.from}:${d.to}`))]
    .map((pair) => shown.filter((d) => `${d.from}:${d.to}` === pair));
  const title = ({ from, to }: Debt) =>
    view === "pay" ? `Pay ${names[to]}` : `${names[from]} pays ${view === "paid" ? "you" : names[to]}`;

  const everything = shown.map((d) => inPayIn(d.amount, d.currency));
  const on = shown.filter(isOn);
  const sums: Record<string, number> = {};
  let problem = "";
  for (const d of on) {
    const amount = amountOf(d);
    const paid = amount ? inPayIn(amount, d.currency) : null;
    if (!amount) problem ||= `Check the ${d.currency} amount`;
    else if (!paid) problem ||= `Enter the ${d.currency} rate`;
    else sums[payIn ?? d.currency] = (sums[payIn ?? d.currency] ?? 0) + paid;
  }
  const total = balanceList(sums, base).map(([c, sum]) => formatMoney(sum, c)).join(" + ");

  const drafts = (): PaymentDraft[] => on.map((d) => {
    const key = keyOf(d);
    if (!ids.current.has(key)) ids.current.set(key, crypto.randomUUID());
    return {
      id: ids.current.get(key)!, from: d.from, to: d.to, currency: d.currency, amount: typedAmount(d),
      ...(payIn && payIn !== d.currency ? { payIn, rate: typedRate(d.currency) } : {}),
    };
  });

  return (
    <div className="claims settle">
      {views.length > 1 && (
        <div className="seg" role="group" aria-label="Whose payments">
          {views.map((v) => (
            <button key={v} type="button" aria-pressed={v === view}
              onClick={() => { setView(v); setTicked([]); }}>
              {LABELS[v]}
            </button>
          ))}
        </div>
      )}

      {pairs.map((list) => {
        const all = list.every(isOn);
        return (
          <section key={`${list[0].from}:${list[0].to}`} className="card">
            <div className="head">
              <h2>{title(list[0])}</h2>
              {list.length > 1 && (
                <button type="button" className="link" onClick={() => toggle(list, !all)}>
                  {all ? "Untick all" : "Tick all"}
                </button>
              )}
            </div>
            <ul className="list">
              {list.map((d) => {
                const amount = isOn(d) ? amountOf(d) : d.amount;
                const paid = amount ? inPayIn(amount, d.currency) : null;
                const left = d.amount - (amount ?? d.amount);
                return (
                  <li key={d.currency} className="debt" data-on={isOn(d)}>
                    <div>
                      <label>
                        <input type="checkbox" checked={isOn(d)} onChange={(e) => toggle([d], e.target.checked)} />
                        <span>
                          {formatMoney(d.amount, d.currency)}
                          {left > 0 && <small>{formatMoney(left, d.currency)} will be left</small>}
                          {left < 0 && <small className="neg">{formatMoney(-left, d.currency)} more than owed</small>}
                        </span>
                      </label>
                      {isOn(d) && (
                        <input className="share" inputMode="decimal" autoComplete="off" value={typedAmount(d)}
                          aria-label={`${d.currency} amount paid`} aria-invalid={!amount}
                          onChange={(e) => setAmounts({ ...amounts, [keyOf(d)]: e.target.value })} />
                      )}
                      <span className="muted">{d.currency}</span>
                    </div>
                    {payIn && d.currency !== payIn && (
                      <p className="swap">
                        <span>{paid ? `In ${payIn}` : `Needs the ${d.currency} rate below`}</span>
                        {paid && <strong>{formatMoney(paid, payIn)}</strong>}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {canConvert && (
        <section className="card stack">
          <div>
            <span className="field-label" id="pay-in">Pay in</span>
            <div className="seg wrap" role="group" aria-labelledby="pay-in">
              {[null, ...targets].map((c) => (
                <button key={c ?? "each"} type="button" aria-pressed={c === payIn} onClick={() => setChosen(c)}>
                  {c ? `All ${c}` : "As owed"}
                </button>
              ))}
            </div>
          </div>
          {payIn && foreign.map((c) => {
            const last = lastRates[rateKey(c, payIn)];
            return (
              <div key={c}>
                <label className="rate">
                  1 {c} =
                  <input inputMode="decimal" autoComplete="off" placeholder="Rate" value={typedRate(c)}
                    aria-invalid={typedRate(c) !== "" && !parseRate(typedRate(c))}
                    onChange={(e) => setRates({ ...rates, [rateKey(c, payIn)]: e.target.value })} />
                  {payIn}
                </label>
                {last && typedRate(c) === last.rate && (
                  <small>Last used in this group on {formatDay(last.date)}. Change it to today’s rate.</small>
                )}
              </div>
            );
          })}
          {payIn && (
            <div className="simulated" role="status">
              <span>
                Everything comes to
                <small>Just a preview until you save</small>
              </span>
              <strong>
                {everything.every((n) => n !== null)
                  ? formatMoney(everything.reduce<number>((sum, n) => sum + n!, 0), payIn) : "–"}
              </strong>
            </div>
          )}
        </section>
      )}

      {/* The button is in the bar below, so the date is tied to that form by its id. */}
      <div className="card"><label>Date<DateInput name="date" form="settle-up" /></label></div>

      <div className="card sharebar">
        {on.length === 0 ? (
          <span className="grow muted" role="status">Tick what was paid</span>
        ) : (
          <>
            <span className="grow">
              <small>{view === "pay" ? "You pay" : view === "paid" ? "You get" : "Total"}</small>
              <strong>{problem ? "–" : total}</strong>
            </span>
            {problem ? <span className="neg" role="status">{problem}</span> : (
              <ActionForm id="settle-up" action={recordPayments}
                submit={on.length === 1 ? "Save payment" : `Save ${on.length} payments`}
                values={{ group: groupId }} extra={() => ({ payments: JSON.stringify(drafts()) })} />
            )}
          </>
        )}
      </div>
    </div>
  );
}
