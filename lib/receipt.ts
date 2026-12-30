import { parseAmount, toInput } from "@/lib/money";
import { allocate } from "@/lib/split";

export type ReceiptItem = { id: string; name: string; quantity: number; amount: number };
export type Claim = { item_id: string; user_id: string; shares: number };
/** Charges on the whole receipt. All are positive except rounding, which can go either way. */
export type Charges = { service: number; tax: number; discount: number; rounding: number };

export type PersonShare = { user_id: string; items: number; total: number } & Charges;
export type ReceiptSplit = {
  subtotal: number;
  total: number;
  people: PersonShare[];
  /** What nobody has claimed yet, before and after its part of the charges. */
  unclaimed: { items: number; total: number };
  /** item id → how many of it are still unclaimed; items with nothing left are absent. */
  left: Record<string, number>;
};

export const receiptTotal = (subtotal: number, c: Charges) =>
  subtotal + c.service + c.tax - c.discount + c.rounding;

/** Three people typing 0.33 have still shared the whole item. */
const TOLERANCE = 0.011;

/** What one claim comes to before charges, given how much of the item was claimed altogether. */
function claimCost(item: ReceiptItem, shares: number, claimed: number): number {
  const open = item.quantity - claimed > TOLERANCE;
  return (item.amount * shares) / (open ? item.quantity : claimed);
}

/** The same for showing next to the claims on one item, rounded to a cent. */
export const claimCosts = (item: ReceiptItem, on: Claim[]) => {
  const claimed = on.reduce((sum, c) => sum + Number(c.shares), 0);
  return new Map(on.map((c) => [c.user_id, Math.round(claimCost(item, Number(c.shares), claimed))]));
};

/**
 * Works out what everyone owes.
 *
 * Each item is priced per unit: claiming 1 of 3 beers costs a third of the line and leaves two
 * for others. When the claims come to more than there is (four people each claiming one plate),
 * the item is shared in proportion to them.
 *
 * Service charge, GST, discount and rounding are then shared in proportion to what each person's
 * items cost, which is how they were charged. Everything adds up to the receipt's total exactly.
 */
export function splitReceipt(items: ReceiptItem[], claims: Claim[], charges: Charges): ReceiptSplit {
  const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
  const cost = new Map<string, number>();
  const left: Record<string, number> = {};
  let unclaimedCost = 0;

  for (const item of items) {
    const mine = claims.filter((c) => c.item_id === item.id);
    const claimed = mine.reduce((sum, c) => sum + Number(c.shares), 0);
    const remaining = item.quantity - claimed;
    const open = remaining > TOLERANCE;
    if (open) {
      left[item.id] = Number(remaining.toFixed(4));
      unclaimedCost += (item.amount * remaining) / item.quantity;
    }
    for (const c of mine) {
      cost.set(c.user_id, (cost.get(c.user_id) ?? 0) + claimCost(item, Number(c.shares), claimed));
    }
  }

  // A fixed order, so the browser and the server give leftover cents to the same people.
  const ids = [...cost.keys()].sort();
  const weights = [...ids.map((id) => cost.get(id)!), unclaimedCost];
  const share = (amount: number) =>
    amount === 0 || subtotal === 0
      ? weights.map(() => 0)
      : allocate(Math.abs(amount), weights).map((part) => (amount < 0 ? -part : part));
  const parts = {
    items: share(subtotal),
    service: share(charges.service),
    tax: share(charges.tax),
    discount: share(charges.discount),
    rounding: share(charges.rounding),
  };
  const row = (i: number) => {
    const c = {
      service: parts.service[i], tax: parts.tax[i], discount: parts.discount[i], rounding: parts.rounding[i],
    };
    return { items: parts.items[i], ...c, total: receiptTotal(parts.items[i], c) };
  };
  const rest = row(ids.length);
  return {
    subtotal,
    total: receiptTotal(subtotal, charges),
    people: ids.map((user_id, i) => ({ user_id, ...row(i) })),
    unclaimed: { items: rest.items, total: rest.total },
    left,
  };
}

/** Items that still have to be claimed before the receipt can be finished. Free ones don't. */
export const openItems = (items: ReceiptItem[], split: ReceiptSplit) =>
  items.filter((item) => item.amount > 0 && item.id in split.left);

/** "2", "0.5" or "1/3" → a number with up to 4 decimals; blank → 0; anything else → null. */
export function parseShares(text: string): number | null {
  const trimmed = text.trim().replace(/\s*\/\s*/, "/");
  if (trimmed === "") return 0;
  const match = /^(\d{1,3}(?:\.\d*)?|\.\d+)(?:\/(\d{1,3}))?$/.exec(trimmed);
  if (!match) return null;
  const value = Number(match[1]) / (match[2] === undefined ? 1 : Number(match[2]));
  return Number.isFinite(value) && value <= 999 ? Number(value.toFixed(4)) : null;
}

/** Like parseAmount, but allows a minus sign: rounding is often a cent or two down. */
export function parseSignedAmount(text: string, currency: string): number | null {
  const trimmed = text.trim();
  const negative = /^[-−]/.test(trimmed);
  const amount = parseAmount(negative ? trimmed.slice(1) : trimmed, currency);
  return amount === null ? null : negative && amount > 0 ? -amount : amount;
}

// --- The form ----------------------------------------------------------------

/** What the receipt form holds: amounts as typed. */
export type ReceiptDraft = {
  title: string;
  category: string;
  currency: string;
  date: string;
  items: { id: string; name: string; quantity: string; amount: string }[];
  service: string;
  tax: string;
  discount: string;
  rounding: string;
};

export type ParsedReceipt = { items: ReceiptItem[]; charges: Charges };

/** Reads the form's items and charges. Lines left completely empty are skipped. */
export function parseReceipt(
  draft: Pick<ReceiptDraft, "items" | "currency" | "service" | "tax" | "discount" | "rounding">
): ({ ok: true } & ParsedReceipt) | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  const items: ReceiptItem[] = [];
  for (const line of draft.items) {
    const name = line.name.trim();
    if (!name && !line.amount.trim()) continue;
    if (!name || name.length > 120) return fail("Give every item a name");
    const amount = parseAmount(line.amount, draft.currency);
    if (amount === null) return fail(`Check the price of ${name}`);
    const quantity = /^\d{1,3}$/.test(line.quantity.trim()) ? Number(line.quantity) : 0;
    if (quantity < 1) return fail(`Check how many ${name} there were`);
    items.push({ id: line.id, name, quantity, amount });
  }
  const read = (text: string) => (text.trim() === "" ? 0 : parseAmount(text, draft.currency));
  const service = read(draft.service);
  const tax = read(draft.tax);
  const discount = read(draft.discount);
  const rounding = draft.rounding.trim() === "" ? 0 : parseSignedAmount(draft.rounding, draft.currency);
  if (service === null) return fail("Check the service charge");
  if (tax === null) return fail("Check the GST");
  if (discount === null) return fail("Check the discount");
  if (rounding === null) return fail("Check the rounding");
  const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
  const charges = { service, tax, discount, rounding };
  if (subtotal <= 0) return fail("Add at least one item with a price");
  if (discount > subtotal) return fail("The discount is more than the items cost");
  if (receiptTotal(subtotal, charges) <= 0) return fail("The total has to be more than zero");
  return { ok: true, items, charges };
}

/** Signed version of toInput; zero becomes blank. */
export const chargeInput = (minor: number, currency: string) =>
  minor === 0 ? "" : toInput(minor, currency);
