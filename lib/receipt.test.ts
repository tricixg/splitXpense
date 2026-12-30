import { describe, expect, it } from "vitest";
import {
  claimCosts, openItems, parseReceipt, parseShares, parseSignedAmount, splitReceipt, type Charges, type Claim, type ReceiptItem,
} from "@/lib/receipt";

const item = (id: string, quantity: number, amount: number): ReceiptItem => ({ id, name: id, quantity, amount });
const claim = (item_id: string, user_id: string, shares = 1): Claim => ({ item_id, user_id, shares });
const none: Charges = { service: 0, tax: 0, discount: 0, rounding: 0 };
const totals = (items: ReceiptItem[], claims: Claim[], charges = none) => {
  const split = splitReceipt(items, claims, charges);
  return { ...Object.fromEntries(split.people.map((p) => [p.user_id, p.total])), rest: split.unclaimed.total };
};

describe("splitting a receipt", () => {
  it("shares 10% service and 9% GST in proportion to what each person had", () => {
    // 20.00 and 10.00, service 3.00, GST 9% of 33.00 = 2.97.
    const split = splitReceipt([item("fish", 1, 2000), item("rice", 1, 1000)], [claim("fish", "ann"), claim("rice", "ben")],
      { ...none, service: 300, tax: 297 });
    expect(split.people).toEqual([
      { user_id: "ann", items: 2000, service: 200, tax: 198, discount: 0, rounding: 0, total: 2398 },
      { user_id: "ben", items: 1000, service: 100, tax: 99, discount: 0, rounding: 0, total: 1199 },
    ]);
    expect(split.total).toBe(3597);
  });

  it("splits one item between everyone who claims it, evenly or by share", () => {
    expect(totals([item("pizza", 1, 3000)], [claim("pizza", "ann"), claim("pizza", "ben")])).toEqual({ ann: 1500, ben: 1500, rest: 0 });
    expect(totals([item("pizza", 1, 3000)], [claim("pizza", "ann", 2), claim("pizza", "ben")])).toEqual({ ann: 2000, ben: 1000, rest: 0 });
  });

  it("leaves what nobody claimed, with its part of the charges", () => {
    const beers = [item("beer", 3, 3000)];
    expect(totals(beers, [claim("beer", "ann")], { ...none, tax: 270 })).toEqual({ ann: 1090, rest: 2180 });
    expect(totals([item("cake", 1, 1000)], [claim("cake", "ann", 0.25)])).toEqual({ ann: 250, rest: 750 });
    // Four people sharing three.
    expect(totals([item("prawn", 3, 1200)], ["a", "b", "c", "d"].map((u) => claim("prawn", u)))).toEqual({ a: 300, b: 300, c: 300, d: 300, rest: 0 });
  });

  it("treats three people with 0.33 as the whole item", () => {
    const items = [item("cake", 1, 1000)];
    const split = splitReceipt(items, ["a", "b", "c"].map((u) => claim("cake", u, 0.33)), none);
    expect(openItems(items, split)).toEqual([]);
    expect(split.people.map((p) => p.total)).toEqual([334, 333, 333]);
  });

  it("shows what each claim on an item comes to", () => {
    const cost = (...claims: Claim[]) => Object.fromEntries(claimCosts(item("beer", 3, 3000), claims));
    expect(cost(claim("beer", "ann"))).toEqual({ ann: 1000 });
    expect(cost(claim("beer", "ann", 2), claim("beer", "ben", 4))).toEqual({ ann: 1000, ben: 2000 });
  });

  it("doesn't wait for free items", () => {
    const items = [item("rice", 1, 500), item("water", 1, 0)];
    expect(openItems(items, splitReceipt(items, [claim("rice", "ann")], none))).toEqual([]);
  });

  it("handles a receipt nobody has claimed from", () => {
    expect(totals([item("rice", 1, 500)], [], { ...none, tax: 45 })).toEqual({ rest: 545 });
  });

  it("always adds up exactly, and nobody pays less than nothing", () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 500; round++) {
      const items = Array.from({ length: 1 + random(8) }, (_, i) => item(`i${i}`, 1 + random(4), 1 + random(5000)));
      const claims = items.flatMap((i) => ["a", "b", "c", "d"].filter(() => random(2)).map((u) => claim(i.id, u, (1 + random(30)) / 10)));
      const subtotal = items.reduce((sum, i) => sum + i.amount, 0);
      const charges = { service: random(1000), tax: random(1000), discount: random(subtotal), rounding: random(3) - 2 };
      const split = splitReceipt(items, claims, charges);
      const all = [...split.people, split.unclaimed];
      expect(all.reduce((sum, p) => sum + p.total, 0)).toBe(split.total);
      expect(all.reduce((sum, p) => sum + p.items, 0)).toBe(subtotal);
      if (charges.rounding >= 0) expect(Math.min(...all.map((p) => p.total))).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("the receipt form", () => {
  it.each([["2", 2], ["0.5", 0.5], [".25", 0.25], ["1/2", 0.5], ["1 / 3", 0.3333], ["", 0]])(
    "reads %j as a share", (text, shares) => expect(parseShares(text)).toBe(shares)
  );
  it.each(["-1", "1/0", "half", "1/2/3", "1000"])("rejects %j as a share", (text) => expect(parseShares(text)).toBeNull());

  it("reads negative rounding", () => {
    expect(parseSignedAmount("-0.02", "SGD")).toBe(-2);
    expect(parseSignedAmount("0.02", "SGD")).toBe(2);
    expect(parseSignedAmount("--1", "SGD")).toBeNull();
  });

  const draft = { currency: "SGD", service: "", tax: "0.90", discount: "", rounding: "", items: [{ id: "x", name: " Rice ", quantity: "2", amount: "10" }] };
  it("reads items and charges, skipping empty lines", () => {
    expect(parseReceipt({ ...draft, items: [...draft.items, { id: "y", name: "", quantity: "1", amount: "" }] })).toEqual({
      ok: true, items: [{ id: "x", name: "Rice", quantity: 2, amount: 1000 }], charges: { ...none, tax: 90 },
    });
  });
  it.each([
    [{ items: [] }, /at least one/], [{ tax: "x" }, /GST/], [{ discount: "11" }, /discount/],
    [{ items: [{ id: "x", name: "Rice", quantity: "0", amount: "1" }] }, /how many/],
  ])("explains what is wrong %#", (change, message) => {
    const result = parseReceipt({ ...draft, ...change });
    expect(result.ok ? "" : result.error).toMatch(message);
  });
});
