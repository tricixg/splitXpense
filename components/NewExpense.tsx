"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ExpenseForm } from "@/components/ExpenseForm";
import { ReceiptForm } from "@/components/ReceiptForm";
import { StayForm } from "@/components/StayForm";
import { JustJoined } from "@/components/JustJoined";
import { WhoIsIn } from "@/components/WhoIsIn";
import { ACCOMMODATION } from "@/lib/categories";
import type { Person } from "@/lib/people";
import { NO_GROUP } from "@/lib/places";
import { usePeople } from "@/lib/use-people";
import { useReady } from "@/lib/use-ready";

/** What both forms for an amount ask for, kept when the category switches between them. */
export type Basics = {
  description: string; amount: string; currency: string; paidBy: string; date: string;
};
export type SwitchCategory = (category: string, basics: Basics) => void;

type Group = { id: string; name: string; emoji: string; size: number };
export type How = "amount" | "receipt";

/** How many groups to list before "Show all". */
const FEW = 5;

const HOW: { id: How; label: string; about: string; icon: string }[] = [
  { id: "amount", label: "Enter an amount", about: "One total, split between people", icon: "M4 20l1-4.5L16.5 4 20 7.5 8.5 19zM14 6.5 17.5 10" },
  { id: "receipt", label: "Upload a receipt", about: "Everyone picks what they had", icon: "M5.5 3v18l2.2-1.5L9.8 21l2.2-1.5 2.2 1.5 2.1-1.5 2.2 1.5V3zM9 8h6M9 12h6" },
];

/**
 * The one form for anything new: first how to add it and who it is with, then the rest.
 * The group is in the address, so its people come from the server; what was typed stays.
 */
export function NewExpense({ groups, chosen, from, baseCurrency, people: given, viewerId, startHow, scanning }: {
  groups: Group[];
  /** A group's id, NO_GROUP, or null while nothing is picked. */
  chosen: string | null;
  /** The group whose page this was opened from, kept in the address for the way back. */
  from?: string;
  baseCurrency: string;
  /** Everyone in the chosen group, or only the viewer without one. */
  people: Person[];
  viewerId: string;
  startHow: How;
  /** Whether photos can be read. */
  scanning: boolean;
}) {
  const router = useRouter();
  const ready = useReady();
  const [how, setHow] = useState(startHow);
  const [picked, setPicked] = useState(chosen);
  const [changing, setChanging] = useState(false);
  const [showAll, setShowAll] = useState(false);
  /** Person → whether they are left out, once someone has tapped a name. */
  const [left, setLeft] = useState<Record<string, boolean>>({});
  const [loading, startLoading] = useTransition();
  const [start, setStart] = useState<{ category: string; basics: Basics }>();

  function pick(id: string) {
    setPicked(id);
    setChanging(false);
    if (id === chosen) return;
    setLeft({});
    startLoading(() => router.replace(`/expenses/new?group=${id}${from ? `&from=${from}` : ""}`, { scroll: false }));
  }

  const group = groups.find((g) => g.id === chosen);
  const listed = showAll ? groups : groups.filter((g, i) => i < FEW || g.id === picked);
  const listing = !chosen || changing || loading;
  const { people, joined } = usePeople(group?.id, given);
  // Whoever joins while the page is open is left out until their name is tapped.
  const isOut = (p: Person) => left[p.user_id] ?? joined.includes(p);
  const out = people.filter(isOut).map((p) => p.user_id);
  const setOut = (next: string[]) => setLeft(Object.fromEntries(people.map((p) => [p.user_id, next.includes(p.user_id)])));
  const members = people.filter((p) => !out.includes(p.user_id));
  const leftOut = people.filter((p) => isOut(p) && !joined.includes(p)).map((p) => p.name);
  const stay = Boolean(group) && start?.category === ACCOMMODATION.id;
  const onSwitch: SwitchCategory = (category, basics) => setStart({ category, basics });
  const shared = { groupId: group?.id, baseCurrency, viewerId };

  return (
    <>
      <section className="card form">
        <h2>How do you want to add it?</h2>
        <div className="row2">
          {HOW.map((h) => (
            <button key={h.id} type="button" className="tile" aria-pressed={how === h.id} disabled={!ready}
              onClick={() => setHow(h.id)}>
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={h.icon} /></svg>
              <strong>{h.label}</strong>
              <small>{h.about}</small>
            </button>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="head">
          <h2 id="who">Who is it with?</h2>
          {!listing && (
            <button type="button" className="link" aria-label="Change who it is with" disabled={!ready}
              onClick={() => setChanging(true)}>Change</button>
          )}
        </div>
        {listing ? (
          <>
            <ul className="list" aria-labelledby="who" aria-busy={loading}>
              {listed.map((g) => (
                <li key={g.id}>
                  <Choice on={picked === g.id} disabled={!ready} pick={() => pick(g.id)} emoji={g.emoji} name={g.name}
                    about={`${g.size} ${g.size === 1 ? "person" : "people"}`} />
                </li>
              ))}
              <li>
                <Choice on={picked === NO_GROUP} disabled={!ready} pick={() => pick(NO_GROUP)} emoji="🔗" name="No group"
                  about="Get a code. Friends use it to join this expense only." />
              </li>
            </ul>
            <div className="links">
              {listed.length < groups.length && (
                <button type="button" className="link" onClick={() => setShowAll(true)}>Show all {groups.length} groups</button>
              )}
              <Link href="/groups/new" className="link">Add a new group</Link>
            </div>
            {loading && <p className="muted" role="status">Loading…</p>}
          </>
        ) : (
          <>
            <div className="item">
              <span className="avatar" aria-hidden>{group?.emoji ?? "🔗"}</span>
              <span className="grow">
                <strong>{group?.name ?? "No group"}</strong>
                <small>{group ? `${people.length} ${people.length === 1 ? "person" : "people"}` : "Friends join with a code"}</small>
              </span>
            </div>
            {group && people.length > 1 && (
              <div className="whoisin">
                <div className="head">
                  <h3>Who’s in this expense?</h3>
                  <span className="muted">{out.length ? `${members.length} of ${people.length}` : "Everyone"}</span>
                </div>
                <JustJoined people={joined.filter(isOut)} how="Tap their name to include them." />
                <WhoIsIn people={people} out={out} onChange={setOut} />
                <p className="muted" role="status">
                  {leftOut.length
                    ? `${leftOut.join(", ")} won’t be charged.`
                    : "Tap a name to leave them out."}
                </p>
              </div>
            )}
          </>
        )}
      </section>

      {/* Both stay in the page, so nothing typed is lost by looking at the other one, or changing the group. */}
      {chosen && (
        <div hidden={loading}>
          <div hidden={how !== "amount"}>
            {/* The key replays the entrance when accommodation switches the form. */}
            <div key={String(stay)} className={start && "enter"}>
              {stay && group
                ? <StayForm {...shared} groupId={group.id} people={members} payers={people} basics={start?.basics} onSwitch={onSwitch} />
                : <ExpenseForm {...shared} people={members} payers={people} basics={start?.basics}
                    startCategory={start?.category === ACCOMMODATION.id ? undefined : start?.category}
                    onSwitch={group && onSwitch}
                    submit={group ? `Add to ${group.name}` : "Save and get code"}
                    note={group ? "Everyone in the group will see it." : "Next, you’ll share the code with your friends."} />}
            </div>
          </div>
          <div hidden={how !== "receipt"}>
            <ReceiptForm {...shared} people={people} scanning={scanning}
              claimers={group && out.length ? members.map((p) => p.user_id) : undefined}
              submit={group ? "Save and pick items" : "Save and get code"}
              note={!group ? "Next, you’ll share the code with your friends."
                : out.length ? `Next, ${members.length === 1 ? "one person" : `these ${members.length} people`} can pick what they had.`
                  : "Next, everyone in the group can pick what they had."} />
          </div>
        </div>
      )}
    </>
  );
}

function Choice({ on, pick, disabled, emoji, name, about }: {
  on: boolean; pick: () => void; disabled: boolean; emoji: string; name: string; about: string;
}) {
  return (
    <button type="button" className="item choice" aria-pressed={on} disabled={disabled} onClick={pick}>
      <span className="avatar" aria-hidden>{emoji}</span>
      <span className="grow"><strong>{name}</strong><small>{about}</small></span>
      <span className="muted" aria-hidden>{on ? "✓" : "›"}</span>
    </button>
  );
}
