"use client";

import { useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { saveReceiptPeople } from "@/app/actions";
import { WhoIsIn } from "@/components/WhoIsIn";
import { OFFLINE_ERROR } from "@/lib/errors";
import { useReady } from "@/lib/use-ready";

/** Who can pick items on a group's receipt, and a way to change it. */
export function ReceiptPeople({ receiptId, groupName, people, included }: {
  receiptId: string;
  groupName: string;
  /** Everyone in the group. */
  people: { user_id: string; name: string }[];
  /** The ids of those on the receipt. */
  included: string[];
}) {
  const ready = useReady();
  /** Who is left out while choosing; null when not choosing. */
  const [out, setOut] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [saving, startSaving] = useTransition();
  const on = people.filter((p) => included.includes(p.user_id));
  const current = people.filter((p) => !included.includes(p.user_id)).map((p) => p.user_id);

  function save() {
    if (!out) return;
    setError("");
    if (out.length === current.length && out.every((id) => current.includes(id))) return setOut(null);
    startSaving(async () => {
      try {
        const result = await saveReceiptPeople(receiptId,
          out.length ? people.filter((p) => !out.includes(p.user_id)).map((p) => p.user_id) : null);
        if (result?.error) setError(result.error);
        else setOut(null);
      } catch (e) {
        unstable_rethrow(e);
        setError(OFFLINE_ERROR);
      }
    });
  }

  return (
    <section className="card form">
      <div className="head">
        <span className="grow">
          <strong>{current.length ? on.map((p) => p.name).join(", ") || "Nobody" : `Everyone in ${groupName}`}</strong>
          <small>{on.length} of {people.length} can pick items</small>
        </span>
        {people.length > 1 && (
          <button type="button" className="btn ghost" disabled={!ready || saving}
            onClick={() => (out ? save() : setOut(current))}>
            {saving ? "Saving…" : out ? "Done" : "Change"}
          </button>
        )}
      </div>
      {out && (
        <>
          <WhoIsIn people={people} out={out} onChange={setOut} disabled={saving} />
          <p className="muted">Leaving someone out also clears what they picked.</p>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
