"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { saveReceipt, scanReceipt } from "@/app/actions";
import { localToday } from "@/components/DateInput";
import { CATEGORIES } from "@/lib/categories";
import { CURRENCIES, formatMoney, parseAmount } from "@/lib/money";
import { preparePhoto } from "@/lib/photo";
import { parseReceipt, receiptTotal, type ReceiptDraft } from "@/lib/receipt";
import { useReady } from "@/lib/use-ready";

type Line = ReceiptDraft["items"][number];
const newLine = (line?: Omit<Line, "id">): Line => ({
  id: crypto.randomUUID(), name: "", quantity: "1", amount: "", ...line,
});

const CHARGES = [
  { key: "service", label: "Service charge" },
  { key: "tax", label: "GST / tax" },
  { key: "discount", label: "Discount" },
  { key: "rounding", label: "Rounding" },
] as const;

export function ReceiptForm({
  groupId, baseCurrency, people, viewerId, scanning, existing, claimers, submit = "Save changes", note,
}: {
  /** Left out for a receipt of its own. */
  groupId?: string;
  baseCurrency: string;
  people: { user_id: string; name: string }[];
  viewerId: string;
  /** Whether photos can be read. */
  scanning: boolean;
  existing?: { id: string; paidBy: string; draft: ReceiptDraft };
  /** Who can claim items of a new receipt; left out for everyone in the group. */
  claimers?: string[];
  submit?: string;
  /** Under the button: what happens next. */
  note?: string;
}) {
  const [typedDraft, setDraft] = useState<ReceiptDraft>(existing?.draft ?? {
    title: "", category: "food", currency: "", date: "", items: [],
    service: "", tax: "", discount: "", rounding: "",
  });
  // Until a currency is picked it follows the group, which can change while the form is open.
  const draft = { ...typedDraft, currency: typedDraft.currency || baseCurrency };
  const [pickedPayer, setPaidBy] = useState(existing?.paidBy ?? viewerId);
  const paidBy = people.some((p) => p.user_id === pickedPayer) ? pickedPayer : viewerId;
  /** With a photo to read, the fields wait for it or for "type the items in". */
  const [typing, setTyping] = useState(false);
  const [printedTotal, setPrintedTotal] = useState("");
  const [preview, setPreview] = useState("");
  const [scanError, setScanError] = useState("");
  const [scanned, setScanned] = useState(false);
  const [error, setError] = useState("");
  const ready = useReady();
  const [reading, startReading] = useTransition();
  const [saving, startSaving] = useTransition();
  const newId = useRef<string | null>(null);

  // Set in the browser: the date where the person is, and one empty line to type in.
  useEffect(() => setDraft((d) => ({
    ...d, date: d.date || localToday(), items: d.items.length ? d.items : [newLine()],
  })), []);

  const set = (change: Partial<ReceiptDraft>) => setDraft((d) => ({ ...d, ...change }));
  const setLine = (id: string, change: Partial<Line>) =>
    setDraft((d) => ({ ...d, items: d.items.map((l) => (l.id === id ? { ...l, ...change } : l)) }));

  const parsed = parseReceipt(draft);
  const subtotal = parsed.ok ? parsed.items.reduce((sum, i) => sum + i.amount, 0) : 0;
  const total = parsed.ok ? receiptTotal(subtotal, parsed.charges) : null;
  const printed = printedTotal ? parseAmount(printedTotal, draft.currency) : null;
  const showFields = Boolean(existing) || !scanning || typing || scanned;
  const typed = draft.items.some((l) => l.name.trim() || l.amount.trim());

  function onPhoto(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // so the same photo can be chosen again
    if (!file || reading) return;
    if (typed && !window.confirm("Replace the items below with the ones in this photo?")) return;
    setScanError("");
    startReading(async () => {
      let photo;
      try {
        photo = await preparePhoto(file);
      } catch {
        return setScanError("That file couldn’t be opened. Choose a JPEG or PNG photo.");
      }
      setPreview(photo.preview);
      const form = new FormData();
      form.set("photo", photo.blob, "receipt.jpg");
      form.set("currency", draft.currency);
      try {
        const result = await scanReceipt(form);
        if ("error" in result) return setScanError(result.error);
        const { total: printedOnIt, currency, date, title, items, ...rest } = result.scan;
        setDraft((d) => ({
          ...d, ...rest,
          title: title || d.title,
          currency: currency ?? d.currency,
          date: date || d.date,
          items: items.map(newLine),
        }));
        setPrintedTotal(printedOnIt);
        setScanned(true);
      } catch (e) {
        unstable_rethrow(e);
        setScanError("Could not reach the server. Check your connection and try again.");
      }
    });
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving || reading) return;
    if (!parsed.ok) return setError(parsed.error);
    setError("");
    startSaving(async () => {
      try {
        const result = await saveReceipt({
          ...draft,
          id: existing?.id ?? (newId.current ??= crypto.randomUUID()),
          isNew: !existing,
          groupId,
          paidBy,
          people: claimers,
        });
        if (result?.error) setError(result.error);
      } catch (e) {
        unstable_rethrow(e);
        setError("Could not reach the server. Check your connection and try again.");
      }
    });
  }

  return (
    <form method="post" data-ready={ready} className="form" onSubmit={onSubmit}>
      {!existing && scanning && (
        <section className="card scan">
          <h2>Your receipt</h2>
          <p className="muted">
            Get the whole receipt in the photo. We’ll fill in the items and prices for you to check.
          </p>
          <label className="btn block" aria-disabled={!ready || reading}>
            {reading ? "Reading the receipt…" : preview ? "Use another photo" : "Take or choose a photo"}
            <input type="file" accept="image/*" className="hidden-file" onChange={onPhoto} disabled={!ready || reading} />
          </label>
          {!showFields && !reading && (
            <button type="button" className="link" onClick={() => setTyping(true)}>No photo? Type the items in</button>
          )}
          {scanError && <p className="error" role="alert">{scanError}</p>}
          {scanned && (
            <p className="callout" role="status">
              Found {draft.items.length} {draft.items.length === 1 ? "item" : "items"}. Check them against the
              receipt before you continue.
            </p>
          )}
          {preview && (
            // eslint-disable-next-line @next/next/no-img-element -- a local preview, nothing to optimise
            <img src={preview} alt="The receipt you chose" className="photo" />
          )}
        </section>
      )}

      {showFields && (<>
      <section className="card form">
        <label>
          Where is it from?
          <input value={draft.title} onChange={(e) => set({ title: e.target.value })} maxLength={80}
            placeholder="Lau Pa Sat" required />
        </label>
        <div className="row2">
          <label>
            Date
            <input type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} required />
          </label>
          <label>
            Currency
            <select value={draft.currency} onChange={(e) => set({ currency: e.target.value })}>
              {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
        </div>
        <div className="row2">
          <label>
            Paid by
            <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {people.map((p) => <option key={p.user_id} value={p.user_id}>{p.name}</option>)}
            </select>
          </label>
          <label>
            Category
            <select value={draft.category} onChange={(e) => set({ category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.label}</option>)}
            </select>
          </label>
        </div>
        {groupId && draft.currency !== baseCurrency && (
          <p className="muted">
            Balances in {draft.currency} are kept apart from {baseCurrency}. You can convert them to{" "}
            {baseCurrency} when you settle up.
          </p>
        )}
      </section>

      <section className="card form">
        <div>
          <h2>Items</h2>
          <p className="muted">The price is for the whole line, before service charge and GST.</p>
        </div>
        <div className="lines">
          <div className="line muted" aria-hidden><span>Item</span><span>Qty</span><span>Price</span><span /></div>
          {draft.items.map((line, i) => (
            <div key={line.id} className="line">
              <input aria-label={`Item ${i + 1}`} value={line.name} maxLength={120} placeholder="Chicken rice"
                onChange={(e) => setLine(line.id, { name: e.target.value })} />
              <input aria-label={`Quantity of item ${i + 1}`} value={line.quantity} inputMode="numeric" maxLength={3}
                onChange={(e) => setLine(line.id, { quantity: e.target.value })} />
              <input aria-label={`Price of item ${i + 1}`} value={line.amount} inputMode="decimal" placeholder="0.00"
                autoComplete="off" onChange={(e) => setLine(line.id, { amount: e.target.value })} />
              <button type="button" className="btn ghost sm" aria-label={`Remove item ${i + 1}`}
                onClick={() => set({ items: draft.items.filter((l) => l.id !== line.id) })}>×</button>
            </div>
          ))}
        </div>
        <button type="button" className="btn ghost" onClick={() => set({ items: [...draft.items, newLine()] })}>
          Add item
        </button>
      </section>

      <section className="card form">
        <div>
          <h2>Charges</h2>
          <p className="muted">
            Shared in proportion to what each person had. Leave GST blank if the prices already include it.
          </p>
        </div>
        <div className="row2">
          {CHARGES.map(({ key, label }) => (
            <label key={key}>
              {label}
              <input value={draft[key]} inputMode={key === "rounding" ? "text" : "decimal"} autoComplete="off"
                placeholder={key === "rounding" ? "-0.02" : "0.00"} onChange={(e) => set({ [key]: e.target.value })} />
            </label>
          ))}
        </div>
        <p className="total">
          <span>Total</span>
          <strong>{total === null ? "–" : formatMoney(total, draft.currency)}</strong>
        </p>
        {total !== null && printed !== null && printed !== total && (
          <p className="error" role="status">
            The receipt says {formatMoney(printed, draft.currency)}, which is{" "}
            {formatMoney(Math.abs(printed - total), draft.currency)} {printed > total ? "more" : "less"}. Check the
            items and charges.
          </p>
        )}
      </section>

      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="btn block" disabled={!ready || saving || reading}>
        {saving ? "Saving…" : submit}
      </button>
      {note && <p className="muted center">{note}</p>}
      </>)}
    </form>
  );
}
