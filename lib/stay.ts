import { parseAmount } from "@/lib/money";
import { allocateExact } from "@/lib/split";

export const STAY_SPLITS = ["night", "rate", "equal"] as const;
/** night: each night is shared by whoever is there. rate: one price per person per night. */
export type StaySplit = (typeof STAY_SPLITS)[number];
export const MAX_NIGHTS = 60;

/** Someone staying, with the nights they are there; 0 is the first. */
export type Guest = { user_id: string; nights: number[] };
export type Stay = {
  total: number;
  nights: number;
  split: StaySplit;
  /** Part of the total that everyone staying shares equally, such as cleaning. */
  fee: number;
  /** What each night costs, or null if they all cost the same. */
  prices: number[] | null;
  /** Only people who stay at least one night. */
  guests: Guest[];
};

/** A stay as typed into the form. */
export type StayDraft = {
  amount: string;
  currency: string;
  nights: number;
  split: StaySplit;
  fee: string;
  prices: string[] | null;
  guests: Guest[];
};

export function parseStay(draft: StayDraft): { ok: true; stay: Stay } | { ok: false; error: string } {
  const { currency, nights, split } = draft;
  const fail = (error: string) => ({ ok: false as const, error });
  const total = parseAmount(draft.amount, currency);
  if (!total) return fail("Enter the total cost");
  if (!Number.isInteger(nights) || nights < 1 || nights > MAX_NIGHTS) {
    return fail(`A stay can have 1 to ${MAX_NIGHTS} nights`);
  }
  const guests = draft.guests
    .map((g) => ({
      user_id: g.user_id,
      nights: [...new Set(g.nights)].filter((n) => n >= 0 && n < nights).sort((a, b) => a - b),
    }))
    .filter((g) => g.nights.length > 0);
  if (guests.length === 0) return fail("Choose at least one night for someone");

  // Fees and nightly prices make no difference when everyone pays the same.
  const fee = split === "equal" ? 0 : parseAmount(draft.fee.trim() || "0", currency);
  if (fee === null) return fail("Check the fees");
  if (fee > total) return fail("The fees can’t be more than the total");
  let prices: number[] | null = null;
  if (split === "night" && draft.prices) {
    prices = [];
    for (let i = 0; i < nights; i++) {
      const price = parseAmount(draft.prices[i]?.trim() || "0", currency);
      if (price === null) return fail("Check the nightly prices");
      prices.push(price);
    }
    if (prices.reduce((a, b) => a + b, 0) !== total - fee) {
      return fail("The nightly prices must add up to the total, less fees");
    }
  }
  return { ok: true, stay: { total, nights, split, fee, prices, guests } };
}

/** How many people are there on each night. */
export function occupancy(guests: Guest[], nights: number): number[] {
  return Array.from({ length: nights }, (_, i) => guests.filter((g) => g.nights.includes(i)).length);
}

/** What the nights that nobody stays cost, which everyone staying shares. For showing. */
export function emptyCost(stay: Stay): number {
  if (stay.split !== "night") return 0;
  return occupancy(stay.guests, stay.nights).reduce((a, n, i) => a + (n === 0 ? priceOf(stay, i) : 0), 0);
}

/** What a night costs. For showing: it can have a fraction of a cent. */
export const priceOf = (stay: Stay, night: number) =>
  stay.prices ? stay.prices[night] : (stay.total - stay.fee) / stay.nights;

/** What one person pays for a night, or null if nights make no difference. For showing. */
export function nightCost(stay: Stay, night: number): number | null {
  if (stay.split === "equal") return null;
  const there = occupancy(stay.guests, stay.nights);
  return stay.split === "rate"
    ? (stay.total - stay.fee) / there.reduce((a, b) => a + b, 0)
    : priceOf(stay, night) / there[night];
}

/**
 * Everyone's share. Worked out in whole numbers and rounded only once, at the end, so the shares
 * add up to the total and people with the same nights pay the same, give or take a cent.
 */
export function stayShares(stay: Stay): { user_id: string; amount: number }[] {
  const { total, fee, guests, split } = stay;
  const big = BigInt;
  const there = occupancy(guests, stay.nights);
  const base = big(total - fee);
  let weights: bigint[];
  if (split === "equal") {
    weights = guests.map(() => big(1));
  } else if (split === "rate") {
    // base × own nights / all nights + fee / guests, times (all nights × guests)
    const all = big(there.reduce((a, b) => a + b, 0));
    weights = guests.map((g) => base * big(g.nights.length) * big(guests.length) + big(fee) * all);
  } else {
    // Every price times the number of nights, so an even price stays whole.
    const prices = there.map((_, i) => (stay.prices ? big(stay.prices[i]) * big(stay.nights) : base));
    const common = there.reduce((a, n) => (n ? lcm(a, big(n)) : a), big(guests.length));
    const shared = prices.reduce((a, p, i) => (there[i] ? a : a + p), big(fee) * big(stay.nights));
    weights = guests.map((g) =>
      g.nights.reduce((a, i) => a + (prices[i] * common) / big(there[i]), (shared * common) / big(guests.length))
    );
  }
  const amounts = allocateExact(total, weights);
  return guests.map((g, i) => ({ user_id: g.user_id, amount: amounts[i] }));
}

function lcm(a: bigint, b: bigint): bigint {
  let [x, y] = [a, b];
  while (y) [x, y] = [y, x % y];
  return (a / x) * b;
}

export const nightCount = (n: number) => `${n} ${n === 1 ? "night" : "nights"}`;

/** The date `offset` days after check-in, e.g. "Thu, 14 Jan". */
export function stayDay(checkIn: string, offset: number, options: Intl.DateTimeFormatOptions): string {
  const date = new Date(`${checkIn}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return new Intl.DateTimeFormat("en-SG", { ...options, timeZone: "UTC" }).format(date);
}
