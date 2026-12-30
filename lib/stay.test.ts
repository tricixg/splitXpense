import { describe, expect, it } from "vitest";
import { nightCost, parseStay, stayDay, stayShares, type StayDraft } from "@/lib/stay";

/** Four nights: two people stay throughout, one the middle two, one the last two. */
const draft = (over: Partial<StayDraft> = {}): StayDraft => ({
  amount: "960", currency: "SGD", nights: 4, split: "night", fee: "", prices: null,
  guests: [[0, 1, 2, 3], [0, 1, 2, 3], [1, 2], [2, 3]].map((nights, i) => ({ user_id: `u${i}`, nights })),
  ...over,
});
const shares = (over: Partial<StayDraft> = {}) => {
  const parsed = parseStay(draft(over));
  return parsed.ok ? stayShares(parsed.stay).map((s) => s.amount) : parsed.error;
};

describe("stays", () => {
  it("splits by night, by price per night, or equally", () => {
    expect(shares()).toEqual([34000, 34000, 14000, 14000]);
    expect(shares({ split: "rate" })).toEqual([32000, 32000, 16000, 16000]);
    expect(shares({ split: "equal" })).toEqual([24000, 24000, 24000, 24000]);
  });

  it("shares fees equally, on top of the nights", () => {
    expect(shares({ amount: "1000", fee: "40" })).toEqual([35000, 35000, 15000, 15000]);
    expect(shares({ amount: "1000", fee: "40", split: "rate" })).toEqual([33000, 33000, 17000, 17000]);
    expect(shares({ fee: "960" })).toEqual([24000, 24000, 24000, 24000]);
    expect(shares({ fee: "961" })).toMatch(/more than the total/);
    expect(shares({ fee: "x" })).toMatch(/fees/);
  });

  it("uses the price of each night, which must add up", () => {
    expect(shares({ prices: ["200", "240", "320", "200"] }))
      .toEqual([10000 + 8000 + 8000 + 6667, 10000 + 8000 + 8000 + 6667, 16000, 14666]);
    expect(shares({ prices: ["200", "240", "320"] })).toMatch(/add up/);
    expect(shares({ prices: ["1.234", "", "", ""] })).toMatch(/Check/);
    // Only matters when nights are shared.
    expect(shares({ split: "rate", prices: ["1"] })).toEqual([32000, 32000, 16000, 16000]);
  });

  it("shares a night nobody stays between everyone staying", () => {
    const guests = [{ user_id: "a", nights: [0] }, { user_id: "b", nights: [0, 1] }];
    expect(shares({ amount: "90", nights: 3, guests })).toEqual([3000, 6000]);
  });

  it("leaves out people without nights, and nights after the end", () => {
    const guests = [{ user_id: "a", nights: [0, 0, 1] }, { user_id: "b", nights: [7] }];
    const parsed = parseStay(draft({ nights: 2, guests }));
    expect(parsed.ok && parsed.stay.guests).toEqual([{ user_id: "a", nights: [0, 1] }]);
    expect(shares({ nights: 2, guests: [guests[1]] })).toMatch(/at least one night/);
    expect(shares({ nights: 61 })).toMatch(/1 to 60/);
    expect(shares({ amount: "0" })).toMatch(/total cost/);
  });

  it("always adds up, and treats the same nights alike", () => {
    for (const split of ["night", "rate", "equal"] as const) {
      for (let cents = 1; cents < 400; cents += 7) {
        const parts = shares({ amount: (cents / 100).toFixed(2), split, fee: "0.01" }) as number[];
        expect(parts.reduce((a, b) => a + b, 0)).toBe(cents);
        expect(Math.abs(parts[0] - parts[1])).toBeLessThanOrEqual(1);
      }
    }
    const huge = shares({ amount: "9999999999.99", nights: 60 }) as number[];
    expect(huge.reduce((a, b) => a + b, 0)).toBe(999_999_999_999);
  });

  it("shows what a night costs one person", () => {
    const parsed = parseStay(draft());
    expect(parsed.ok && [0, 1, 2, 3].map((n) => nightCost(parsed.stay, n))).toEqual([12000, 8000, 6000, 8000]);
  });

  it("counts days across a month's end", () =>
    expect(stayDay("2026-12-30", 3, { day: "numeric", month: "short" })).toBe("2 Jan"));
});
