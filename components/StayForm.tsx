"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { saveStay } from "@/app/actions";
import { CategorySelect } from "@/components/CategorySelect";
import { localToday } from "@/components/DateInput";
import { JustJoined } from "@/components/JustJoined";
import type { Basics, SwitchCategory } from "@/components/NewExpense";
import { ACCOMMODATION } from "@/lib/categories";
import { CURRENCIES, currencyDecimals, formatMoney, parseAmount, toInput } from "@/lib/money";
import type { Person } from "@/lib/people";
import { allocate } from "@/lib/split";
import {
  MAX_NIGHTS, nightCost, nightCount, occupancy, parseStay, stayDay, stayShares,
  type StayDraft, type StaySplit,
} from "@/lib/stay";
import { usePeople } from "@/lib/use-people";
import { useReady } from "@/lib/use-ready";

export type ExistingStay = StayDraft & {
  id: string; version: number; description: string; paidBy: string; date: string;
};

const SPLITS: { id: StaySplit; label: string; about: string }[] = [
  { id: "night", label: "Share each night", about: "Each night’s cost is shared by whoever is there" },
  { id: "rate", label: "Same price per night", about: "One price for each night a person stays" },
  { id: "equal", label: "Equally", about: "Everyone pays the same, however long they stay" },
];

export function StayForm({
  groupId, baseCurrency, people: given, payers, viewerId, existing, basics, onSwitch,
}: {
  groupId: string;
  baseCurrency: string;
  people: Person[];
  /** Who can have paid, if not only the people staying. */
  payers?: Person[];
  viewerId: string;
  existing?: ExistingStay;
  /** What was already typed in the ordinary expense form. */
  basics?: Basics;
  /** Called when another category is picked, which goes back to that form. */
  onSwitch?: SwitchCategory;
}) {
  // With `payers`, whoever joins is chosen outside this form.
  const { people: known, joined } = usePeople(payers ? undefined : groupId, given);
  const people = payers ? given : known;
  const [description, setDescription] = useState(existing?.description ?? basics?.description ?? "");
  const [amount, setAmount] = useState(existing?.amount ?? basics?.amount ?? "");
  const [currency, setCurrency] = useState(existing?.currency ?? basics?.currency ?? baseCurrency);
  const [paidBy, setPaidBy] = useState(existing?.paidBy ?? basics?.paidBy ?? viewerId);
  const [date, setDate] = useState(existing?.date ?? basics?.date ?? "");
  const [nights, setNights] = useState(existing?.nights ?? 2);
  const [split, setSplit] = useState<StaySplit>(existing?.split ?? "night");
  const [fee, setFee] = useState(existing?.fee ?? "");
  const [prices, setPrices] = useState<string[] | null>(existing?.prices ?? null);
  /** Person → whether they are there on each night. Can be longer than the stay, see `resize`. */
  const [chosen, setThere] = useState<Record<string, boolean[]>>(() =>
    Object.fromEntries(people.map((p) => {
      const own = existing?.guests.find((g) => g.user_id === p.user_id)?.nights ?? [];
      return [p.user_id, Array.from({ length: nights }, (_, i) => !existing || own.includes(i))];
    }))
  );
  // Someone chosen outside this form since it opened is there throughout. Someone who only just
  // joined has no nights until they are picked. Those left out keep theirs, in case they are back.
  const there: Record<string, boolean[]> = { ...chosen, ...Object.fromEntries(
    people.map((p) => [p.user_id, chosen[p.user_id] ?? Array<boolean>(nights).fill(Boolean(payers))])
  ) };
  const [error, setError] = useState("");
  /** Whether to point out what is missing: only after trying to save. */
  const [tried, setTried] = useState(false);
  const ready = useReady();
  const [pending, startTransition] = useTransition();
  const newId = useRef<string | null>(null);

  useEffect(() => setDate((current) => current || localToday()), []);

  const all = Array.from({ length: nights }, (_, i) => i);
  const guests = people.map((p) => ({ user_id: p.user_id, nights: all.filter((i) => there[p.user_id][i]) }));
  const draft: StayDraft = { amount, currency, nights, split, fee, prices: split === "night" ? prices : null, guests };
  const parsed = parseStay(draft);
  const shares = parsed.ok ? stayShares(parsed.stay) : null;
  const shareOf = (id: string) => (shares ? shares.find((s) => s.user_id === id)?.amount ?? 0 : null);

  const occupied = occupancy(guests, nights);
  const staying = guests.some((g) => g.nights.length > 0);
  const empty = all.filter((i) => occupied[i] === 0);
  const total = parseAmount(amount, currency);
  const base = (total ?? 0) - (parseAmount(fee.trim() || "0", currency) ?? 0);

  const nightName = (i: number, options: Intl.DateTimeFormatOptions) =>
    date ? stayDay(date, i, options) : `Night ${i + 1}`;
  const fullName = (i: number) => nightName(i, { weekday: "long", day: "numeric", month: "long" });
  const shortName = (i: number) => nightName(i, { weekday: "short", day: "numeric" });

  /** Someone's cost for a night in a small space: whole units, no currency. */
  function cellText(i: number): string {
    const cost = parsed.ok ? nightCost(parsed.stay, i) : null;
    if (cost === null) return "✓";
    const units = cost / 10 ** currencyDecimals(currency);
    return new Intl.NumberFormat("en-SG", {
      maximumFractionDigits: units >= 10_000 ? 1 : 0, notation: units >= 10_000 ? "compact" : "standard",
    }).format(units);
  }

  function resize(next: number) {
    setNights(next);
    // Nights taken off are remembered; a new one starts with whoever was there the night before.
    setThere(Object.fromEntries(Object.entries(there).map(([id, row]) =>
      [id, row.length < next ? [...row, row[row.length - 1]] : row])));
  }

  function set(value: boolean, ids: string[], days: number[]) {
    setThere(Object.fromEntries(Object.entries(there).map(([id, row]) =>
      [id, ids.includes(id) ? row.map((on, i) => (days.includes(i) ? value : on)) : row])));
  }

  function toggleVaries() {
    setPrices(prices ? null
      : base > 0 ? allocate(base, all.map(() => 1)).map((p) => toInput(p, currency)) : all.map(() => ""));
  }

  function priceStatus(): string {
    if (!total) return "Enter the total cost first";
    const left = base - all.reduce((a, i) => a + (parseAmount(prices?.[i]?.trim() || "0", currency) ?? 0), 0);
    if (left === 0) return "Adds up";
    return `${formatMoney(Math.abs(left), currency)} ${left > 0 ? "left to assign" : "too much"}`;
  }

  /** What the viewer would pay with another way to split. */
  function viewerPays(option: StaySplit): string {
    const other = parseStay({ ...draft, split: option, prices: option === "night" ? prices : null });
    if (!other.ok) return "–";
    return formatMoney(stayShares(other.stay).find((s) => s.user_id === viewerId)?.amount ?? 0, currency);
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setError("");
    setTried(true);
    if (!parsed.ok) return;
    startTransition(async () => {
      try {
        const result = await saveStay({
          ...draft, groupId, description, paidBy, date,
          // The same id on every retry, so a flaky connection can't add the stay twice.
          id: existing?.id ?? (newId.current ??= crypto.randomUUID()),
          isNew: !existing,
          version: existing?.version ?? null,
        });
        if (result?.error) setError(result.error);
      } catch (e) {
        unstable_rethrow(e);
        setError("Could not reach the server. Check your connection and try again.");
      }
    });
  }

  const problem = tried && !parsed.ok ? parsed.error : error;

  return (
    <form method="post" data-ready={ready} className="stack" onSubmit={onSubmit}>
      <div className="card form">
        <label>
          Where are you staying?
          <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={120}
            placeholder="Villa in Ubud" required autoFocus={!existing && !basics} />
        </label>
        <div className="row2">
          <label>
            Total cost
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal"
              placeholder="0.00" autoComplete="off" required />
          </label>
          <label>
            Currency
            <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label>
            Check-in
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <div role="group" aria-label="Nights">
            <span className="field-label" aria-hidden>Nights</span>
            <div className="stepper field">
              <button type="button" aria-label="One night fewer" disabled={nights <= 1}
                onClick={() => resize(nights - 1)}>−</button>
              <strong aria-live="polite">{nights}</strong>
              <button type="button" aria-label="One night more" disabled={nights >= MAX_NIGHTS}
                onClick={() => resize(nights + 1)}>+</button>
            </div>
          </div>
        </div>
        {date && (
          <p className="muted">
            Check-out {nightName(nights, { weekday: "short", day: "numeric", month: "short" })}
            {total ? ` · ${formatMoney(total / nights, currency)} a night` : ""}
          </p>
        )}
        {currency !== baseCurrency && (
          <p className="muted">
            Balances in {currency} are kept apart from {baseCurrency}. You can convert them to{" "}
            {baseCurrency} when you settle up.
          </p>
        )}
        <div className={onSwitch && "row2"}>
          <label>
            Paid by
            <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {(payers ?? people).map((p) => <option key={p.user_id} value={p.user_id}>{p.name}</option>)}
            </select>
          </label>
          {onSwitch && (
            <CategorySelect value={ACCOMMODATION.id} accommodation autoFocus={Boolean(basics)} disabled={pending}
              onChange={(next) => onSwitch(next, { description, amount, currency, paidBy, date })} />
          )}
        </div>
      </div>

      <section className="card">
        <h2>Who’s staying which nights?</h2>
        <p className="muted">Tap a night to change it. Tap a name or date to fill or clear the whole line.</p>
        <JustJoined people={joined.filter((p) => !there[p.user_id].slice(0, nights).includes(true))}
          how="Tap their name to add them to every night." />
        <div className="nights-scroll">
          <table className="nights">
            <thead>
              <tr>
                <td />
                {all.map((i) => (
                  <th key={i} scope="col">
                    <button type="button" aria-label={`${fullName(i)}: everyone on or off`}
                      onClick={() => set(occupied[i] < people.length, people.map((p) => p.user_id), [i])}>
                      {date ? nightName(i, { weekday: "short" }) : "Night"}
                      <strong>{date ? nightName(i, { day: "numeric" }) : i + 1}</strong>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {people.map((p, row) => (
                <tr key={p.user_id}>
                  <th scope="row">
                    <button type="button" aria-label={`${p.name}: every night on or off`}
                      onClick={() => set(guests[row].nights.length < nights, [p.user_id], all)}>
                      {p.name}
                    </button>
                  </th>
                  {all.map((i) => {
                    const mine = there[p.user_id];
                    const on = mine[i];
                    return (
                      <td key={i}>
                        <button type="button" aria-pressed={on} aria-label={`${p.name}, ${fullName(i)}`}
                          className={`${on && i > 0 && mine[i - 1] ? "from" : ""} ${on && i < nights - 1 && mine[i + 1] ? "to" : ""}`}
                          onClick={() => set(!on, [p.user_id], [i])}>
                          {on && cellText(i)}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr>
                <th scope="row" className="muted">Staying</th>
                {all.map((i) => <td key={i} className={occupied[i] ? "" : "neg"}><strong>{occupied[i]}</strong></td>)}
              </tr>
            </tbody>
          </table>
        </div>
        {staying && empty.length > 0 && (
          <p className="warn" role="status">
            Nobody is staying {empty.map(shortName).join(", ")}. Everyone staying helps cover that cost.
          </p>
        )}
      </section>

      <fieldset className="card">
        <h2>How should it be split?</h2>
        <div className="list" role="radiogroup" aria-label="How should it be split?">
          {SPLITS.map((s) => (
            <label key={s.id} className="option">
              <input type="radio" name="split" checked={split === s.id} onChange={() => setSplit(s.id)} />
              <span className="grow">{s.label}<small>{s.about}</small></span>
              <span className="num"><small>You pay</small>{viewerPays(s.id)}</span>
            </label>
          ))}
        </div>
        {split === "night" && (
          <label className="option">
            <input type="checkbox" checked={prices !== null} onChange={toggleVaries} />
            Some nights cost more
          </label>
        )}
        {split === "night" && prices && (
          <>
            <div className="prices">
              {all.map((i) => (
                <label key={i}>
                  {shortName(i)}
                  <input inputMode="decimal" autoComplete="off" placeholder="0" value={prices[i] ?? ""}
                    onChange={(e) => setPrices(all.map((n) => (n === i ? e.target.value : prices[n] ?? "")))} />
                </label>
              ))}
            </div>
            <p className="muted" role="status">{priceStatus()}</p>
          </>
        )}
        {split !== "equal" && (
          <label className="option">
            <span className="grow">Cleaning and other fees<small>Part of the total, shared equally</small></span>
            <input className="share" inputMode="decimal" autoComplete="off" placeholder="0.00" value={fee}
              onChange={(e) => setFee(e.target.value)} />
          </label>
        )}
      </fieldset>

      <section className="card">
        <h2>Everyone’s share</h2>
        <ul className="list">
          {people.map((p, row) => {
            const share = shareOf(p.user_id);
            const count = guests[row].nights.length;
            return (
              <li key={p.user_id} className="person">
                <span className="grow">
                  {p.name} <span className="muted">· {count ? nightCount(count) : "not staying"}</span>
                </span>
                <strong className="num">{share === null ? "–" : formatMoney(share, currency)}</strong>
              </li>
            );
          })}
        </ul>
        <p className="total"><strong>Total</strong><strong>{total ? formatMoney(total, currency) : "–"}</strong></p>
        {problem && <p className="error" role="alert">{problem}</p>}
        <button type="submit" className="btn block finish" disabled={!ready || pending}>
          {pending ? "Saving…" : existing ? "Save changes" : "Add accommodation"}
        </button>
        {!existing && <p className="muted center finish">Friends can change their own nights afterwards.</p>}
      </section>
    </form>
  );
}
