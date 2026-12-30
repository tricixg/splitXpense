"use client";

import { useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { saveMyNights } from "@/app/actions";
import { formatMoney } from "@/lib/money";
import {
  emptyCost, nightCost, nightCount, priceOf, stayDay, stayShares, type Stay,
} from "@/lib/stay";
import { useReady } from "@/lib/use-ready";

type Person = { user_id: string; name: string };

/** A saved stay: the viewer picks their own nights and sees how everyone's share changes. */
export function StayNights({
  id, stay, currency, date, people, viewerId,
}: {
  id: string;
  stay: Stay;
  currency: string;
  date: string;
  people: Person[];
  viewerId: string;
}) {
  const saved = stay.guests.find((g) => g.user_id === viewerId)?.nights ?? [];
  /** Nights the viewer changed but hasn't saved; null follows what is saved. */
  const [picked, setPicked] = useState<number[] | null>(null);
  const [message, setMessage] = useState<{ error?: string; done?: string }>({});
  const ready = useReady();
  const [pending, startTransition] = useTransition();

  // An unsaved night can be gone if someone shortened the stay meanwhile.
  const mine = (picked ?? saved).filter((n) => n < stay.nights);
  const dirty = [...mine].sort((a, b) => a - b).join() !== [...saved].sort((a, b) => a - b).join();
  // Keeps everyone's place in the list, so leftover cents go to the same people as when saving.
  const guests = [
    ...stay.guests.filter((g) => g.user_id !== viewerId),
    ...(mine.length ? [{ user_id: viewerId, nights: mine }] : []),
  ].sort((a, b) => a.user_id.localeCompare(b.user_id));
  const next: Stay = { ...stay, guests };
  const before = new Map(stayShares(stay).map((s) => [s.user_id, s.amount]));
  const after = new Map((guests.length ? stayShares(next) : []).map((s) => [s.user_id, s.amount]));
  const money = (minor: number) => formatMoney(minor, currency);
  const empty = guests.length ? emptyCost(next) : 0;

  function toggle(night: number) {
    setMessage({});
    setPicked(mine.includes(night) ? mine.filter((n) => n !== night) : [...mine, night]);
  }

  function save() {
    if (pending) return;
    startTransition(async () => {
      try {
        const result = await saveMyNights(id, mine);
        setMessage(result ?? {});
        if (!result?.error) setPicked(null);
      } catch (e) {
        unstable_rethrow(e);
        setMessage({ error: "Could not reach the server. Check your connection and try again." });
      }
    });
  }

  return (
    <>
      <section className="card">
        <h2>Which nights are you staying?</h2>
        <p className="muted">
          {stay.split === "night" && "Each night is shared by whoever is there."}
          {stay.split === "rate" && "Everyone pays the same price for each night they stay."}
          {stay.split === "equal" && "Everyone staying pays the same, however long they stay."}
        </p>
        <ul className="list">
          {Array.from({ length: stay.nights }, (_, i) => {
            const on = mine.includes(i);
            const there = people.filter((p) => guests.some((g) => g.user_id === p.user_id && g.nights.includes(i)));
            const cost = on ? nightCost(next, i) : null;
            return (
              <li key={i}>
                <label className="option">
                  <input type="checkbox" checked={on} disabled={pending} onChange={() => toggle(i)} />
                  <span className="grow">
                    {stayDay(date, i, { weekday: "short", day: "numeric", month: "short" })}
                    <small>{there.length ? there.map((p) => p.name).join(", ") : "Nobody yet"}</small>
                  </span>
                  <span className="num">
                    {cost === null ? (on ? "" : "–") : money(cost)}
                    {!on && <small>not staying</small>}
                    {on && stay.split === "night" && <small>{money(priceOf(stay, i))} ÷ {there.length}</small>}
                  </span>
                </label>
              </li>
            );
          })}
          {mine.length > 0 && stay.fee > 0 && (
            <li className="option">
              <span className="grow">Cleaning and other fees</span>
              <span className="num">{money(stay.fee / guests.length)}<small>{money(stay.fee)} ÷ {guests.length}</small></span>
            </li>
          )}
          {mine.length > 0 && empty > 0 && (
            <li className="option">
              <span className="grow">Nights nobody stays<small>Shared by everyone staying</small></span>
              <span className="num">{money(empty / guests.length)}<small>{money(empty)} ÷ {guests.length}</small></span>
            </li>
          )}
        </ul>
        <p className="callout mine">
          <span>{mine.length ? `You pay for ${nightCount(mine.length)}` : "You’re not staying"}</span>
          <strong>{money(after.get(viewerId) ?? 0)}</strong>
        </p>
      </section>

      <section className="card">
        <h2>Everyone’s share</h2>
        <ul className="list">
          {people.map((p) => {
            const count = guests.find((g) => g.user_id === p.user_id)?.nights.length ?? 0;
            const share = after.get(p.user_id) ?? 0;
            const change = guests.length ? share - (before.get(p.user_id) ?? 0) : 0;
            return (
              <li key={p.user_id} className="person">
                <span className="grow">
                  {p.name} <span className="muted">· {count ? nightCount(count) : "not staying"}</span>
                </span>
                <span className="num">
                  <strong>{money(share)}</strong>
                  {change !== 0 && <small>{money(Math.abs(change))} {change > 0 ? "more" : "less"}</small>}
                </span>
              </li>
            );
          })}
        </ul>
        {message.error && <p className="error" role="alert">{message.error}</p>}
        <button type="button" className="btn block finish" disabled={!ready || pending || !dirty} onClick={save}>
          {pending ? "Saving…" : "Save my nights"}
        </button>
        <p className="muted center finish" role="status">
          {message.done ?? (dirty ? "This changes what the others pay too." : "Change a night to see how the shares move.")}
        </p>
      </section>
    </>
  );
}
