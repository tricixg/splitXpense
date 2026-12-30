"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { saveExpense } from "@/app/actions";
import { CategorySelect } from "@/components/CategorySelect";
import { localToday } from "@/components/DateInput";
import { JustJoined } from "@/components/JustJoined";
import type { Basics, SwitchCategory } from "@/components/NewExpense";
import { ACCOMMODATION } from "@/lib/categories";
import { OFFLINE_ERROR, SERVER_ERROR } from "@/lib/errors";
import { CURRENCIES, formatMoney, parseAmount } from "@/lib/money";
import type { Person } from "@/lib/people";
import { clearRejected, rejectField, shake } from "@/lib/reject";
import { computeSplits, type SplitMode } from "@/lib/split";
import { usePeople } from "@/lib/use-people";
import { useReady } from "@/lib/use-ready";

export type ExpenseDraft = {
  id: string;
  description: string;
  category: string;
  amount: string;
  currency: string;
  paidBy: string;
  mode: SplitMode;
  date: string;
  /** user id → text typed next to their name; only the people included. */
  inputs: Record<string, string>;
};

const MODES: { id: SplitMode; label: string }[] = [
  { id: "equal", label: "Equally" },
  { id: "exact", label: "Amounts" },
  { id: "percent", label: "%" },
  { id: "shares", label: "Shares" },
];

export function ExpenseForm({
  groupId, baseCurrency, people: initialPeople, viewerId, existing, basics, startCategory, onSwitch,
}: {
  groupId: string;
  /** The group's currency, picked unless the expense was in another one. */
  baseCurrency: string;
  people: Person[];
  viewerId: string;
  existing?: ExpenseDraft;
  /** What was already typed in the accommodation form, and the category picked there. */
  basics?: Basics;
  startCategory?: string;
  /** Called when accommodation is picked, which has its own form. */
  onSwitch?: SwitchCategory;
}) {
  const { people, joined } = usePeople(groupId, basics?.people ?? initialPeople);
  const [description, setDescription] = useState(existing?.description ?? basics?.description ?? "");
  const [category, setCategory] = useState(existing?.category ?? startCategory ?? "food");
  const [amount, setAmount] = useState(existing?.amount ?? basics?.amount ?? "");
  const [currency, setCurrency] = useState(existing?.currency ?? basics?.currency ?? baseCurrency);
  const [paidBy, setPaidBy] = useState(existing?.paidBy ?? basics?.paidBy ?? viewerId);
  const [mode, setMode] = useState<SplitMode>(existing?.mode ?? "equal");
  const [date, setDate] = useState(existing?.date ?? basics?.date ?? "");
  /** People who join while the form is open are left out until they are ticked. */
  const [included, setIncluded] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(people.map((p) => [p.user_id, existing ? p.user_id in existing.inputs : true]))
  );
  const [inputs, setInputs] = useState<Record<string, string>>(existing?.inputs ?? {});
  const [error, setError] = useState("");
  const ready = useReady();
  const [pending, startTransition] = useTransition();
  const newId = useRef<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const [refused, setRefused] = useState<{ error: string }>();

  // A new object for every answer, so the same error twice shakes twice.
  useEffect(() => {
    if (refused && refused.error !== SERVER_ERROR) shake(form.current?.querySelector(".error"));
  }, [refused]);

  useEffect(() => setDate((current) => current || localToday()), []);

  const total = parseAmount(amount, currency);
  const chosen = people
    .filter((p) => mode !== "equal" || included[p.user_id])
    .map((p) => ({ user_id: p.user_id, input: inputs[p.user_id] ?? "" }));
  const split = total ? computeSplits(total, mode, chosen, currency) : null;
  const shareOf = (id: string) =>
    split?.ok ? split.splits.find((s) => s.user_id === id)?.amount ?? 0 : null;

  function changeCategory(next: string) {
    if (next === ACCOMMODATION.id) onSwitch?.(next, { description, amount, currency, paidBy, date, people });
    else setCategory(next);
  }

  function changeMode(next: SplitMode) {
    setMode(next);
    // Each mode has its own units, so start again; one share each is the usual starting point.
    setInputs(
      next === "shares"
        ? Object.fromEntries(people.filter((p) => included[p.user_id]).map((p) => [p.user_id, "1"]))
        : {}
    );
  }

  /** Running total under the list, so it's clear what is still missing. */
  function progress(): string {
    if (!total) return "Enter the amount first";
    if (mode === "exact") {
      const sum = chosen.reduce((a, p) => a + (parseAmount(p.input || "0", currency) ?? 0), 0);
      const left = total - sum;
      if (left === 0) return "Adds up";
      return `${formatMoney(Math.abs(left), currency)} ${left > 0 ? "left to assign" : "too much"}`;
    }
    if (mode === "percent") {
      const sum = chosen.reduce((a, p) => a + (Number(p.input) || 0), 0);
      return `${Number(sum.toFixed(4))}% of 100%`;
    }
    return split && !split.ok ? split.error : "";
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    clearRejected(form.current);
    if (!total) {
      setError("Enter an amount");
      return rejectField(form.current?.querySelector(".amount"));
    }
    if (split && !split.ok) {
      setError(split.error);
      return shake(form.current?.querySelector(".split"));
    }
    setError("");
    startTransition(async () => {
      try {
        const result = await saveExpense({
          groupId,
          // The same id on every retry, so a flaky connection can't add the expense twice.
          id: existing?.id ?? (newId.current ??= crypto.randomUUID()),
          isNew: !existing,
          description, category, amount, currency, paidBy, mode, date,
          people: chosen,
        });
        if (result?.error) {
          setError(result.error);
          setRefused({ error: result.error });
        }
      } catch (e) {
        unstable_rethrow(e);
        setError(OFFLINE_ERROR);
      }
    });
  }

  return (
    <form ref={form} method="post" data-ready={ready} className="card form" onSubmit={onSubmit}>
      <label>
        What was it for?
        <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={120}
          placeholder="Dinner at Lau Pa Sat" required autoFocus={!existing && !basics} />
      </label>
      <div className="row2">
        <label>
          Amount
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal"
            placeholder="0.00" autoComplete="off" required className="amount" />
        </label>
        <label>
          Currency
          <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
      </div>
      {currency !== baseCurrency && (
        <p className="muted">
          Balances in {currency} are kept apart from {baseCurrency}. You can convert them to{" "}
          {baseCurrency} when you settle up.
        </p>
      )}
      <label>
        Date
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </label>
      <div className="row2">
        <label>
          Paid by
          <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
            {people.map((p) => <option key={p.user_id} value={p.user_id}>{p.name}</option>)}
          </select>
        </label>
        <CategorySelect value={category} onChange={changeCategory} accommodation={Boolean(onSwitch)}
          autoFocus={Boolean(basics)} disabled={pending} />
      </div>

      <fieldset>
        <legend>Split</legend>
        <div className="seg">
          {MODES.map((m) => (
            <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => changeMode(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
        <JustJoined people={joined.filter((p) => (mode === "equal" ? !included[p.user_id] : !inputs[p.user_id]?.trim()))}
          how={mode === "equal" ? "Tick their name to include them." : "Fill in their share to include them."} />
        <ul className="list split">
          {people.map((p) => {
            const share = shareOf(p.user_id);
            return (
              <li key={p.user_id}>
                <label className="person">
                  {mode === "equal" && (
                    <input type="checkbox" checked={included[p.user_id] ?? false}
                      onChange={(e) => setIncluded({ ...included, [p.user_id]: e.target.checked })} />
                  )}
                  <span className="grow">{p.name}</span>
                  {mode !== "exact" && (
                    <span className="muted num">{share === null ? "–" : formatMoney(share, currency)}</span>
                  )}
                  {mode !== "equal" && (
                    <input className="share" inputMode="decimal" value={inputs[p.user_id] ?? ""}
                      placeholder="0" autoComplete="off"
                      onChange={(e) => setInputs({ ...inputs, [p.user_id]: e.target.value })} />
                  )}
                </label>
              </li>
            );
          })}
        </ul>
        <p className="muted" role="status">{progress()}</p>
      </fieldset>

      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="btn block" disabled={!ready || pending}>
        {pending ? "Saving…" : existing ? "Save changes" : "Add expense"}
      </button>
    </form>
  );
}
