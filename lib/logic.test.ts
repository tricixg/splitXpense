import { describe, expect, it } from "vitest";
import { formatJoinCode, parseJoinCode } from "@/lib/join-code";
import { formatMoney, parseAmount, toInput, totalBalances } from "@/lib/money";
import { suggestTransfers } from "@/lib/settle";
import { allocate, computeSplits } from "@/lib/split";

const people = (...inputs: string[]) => inputs.map((input, i) => ({ user_id: `u${i}`, input }));
const amounts = (r: ReturnType<typeof computeSplits>) =>
  r.ok ? r.splits.map((s) => s.amount) : r.error;

describe("money", () => {
  it.each([
    ["12.50", 1250], ["12.5", 1250], ["12", 1200], [".5", 50], ["1,250.05", 125005],
    ["0.29", 29], ["1.15", 115], [" 7. ", 700],
  ])("parses %s", (text, minor) => expect(parseAmount(text, "SGD")).toBe(minor));

  it.each(["", ".", "-5", "1.234", "12,50", "abc", "1e3", "99999999999999"])(
    "rejects %j", (text) => expect(parseAmount(text, "SGD")).toBeNull()
  );

  it("handles currencies without cents", () => {
    expect(parseAmount("1500", "JPY")).toBe(1500);
    expect(parseAmount("15.5", "JPY")).toBeNull();
    expect(toInput(1500, "JPY")).toBe("1500");
    expect(formatMoney(1500, "JPY")).toContain("1,500");
  });

  it("adds up balances per currency without netting groups against each other", () => {
    expect(totalBalances([
      { nets: { SGD: 1200, JPY: -500 } }, { nets: { SGD: -300 } }, { nets: { SGD: 50, USD: 0 } }, { nets: {} },
    ])).toEqual({ owed: { SGD: 1250 }, owing: { JPY: 500, SGD: 300 } });
  });

  it("round-trips through a text field", () => {
    for (const minor of [1, 29, 115, 100000, 999999999]) {
      expect(parseAmount(toInput(minor, "SGD"), "SGD")).toBe(minor);
    }
  });
});

describe("splitting", () => {
  it("never loses or invents a cent", () => {
    for (let total = 1; total < 200; total++) {
      for (const weights of [[1, 1, 1], [1, 2, 4], [33.3, 33.3, 33.4], [0.5, 7, 1, 1, 1, 1, 1]]) {
        const parts = allocate(total, weights);
        expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
        expect(Math.min(...parts)).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("stays exact for the largest amount", () => {
    expect(allocate(1_000_000_000_000, [1, 1, 1])).toEqual([333333333334, 333333333333, 333333333333]);
  });

  it("splits equally", () => {
    expect(amounts(computeSplits(1000, "equal", people("", "", ""), "SGD"))).toEqual([334, 333, 333]);
  });

  it("checks exact amounts against the total and skips blanks", () => {
    expect(amounts(computeSplits(1000, "exact", people("7.50", "2.50", ""), "SGD"))).toEqual([750, 250]);
    expect(amounts(computeSplits(1000, "exact", people("7.50", "2"), "SGD"))).toMatch(/add up/);
  });

  it("requires percentages to total 100", () => {
    expect(amounts(computeSplits(1000, "percent", people("33.3", "33.3", "33.4"), "SGD"))).toEqual([333, 333, 334]);
    expect(amounts(computeSplits(1000, "percent", people("50", "49"), "SGD"))).toMatch(/100/);
  });

  it("splits by shares", () => {
    expect(amounts(computeSplits(900, "shares", people("2", "1", "0"), "SGD"))).toEqual([600, 300]);
    expect(amounts(computeSplits(900, "shares", people("0", ""), "SGD"))).toMatch(/at least one/);
    expect(amounts(computeSplits(900, "shares", people("x"), "SGD"))).toMatch(/Check/);
  });

  it("needs someone to split with", () => {
    expect(amounts(computeSplits(900, "equal", [], "SGD"))).toMatch(/at least one/);
  });
});

describe("settling up", () => {
  const settle = (nets: number[]) => {
    const balances = nets.map((net, i) => ({ user_id: `u${i}`, net }));
    const transfers = suggestTransfers(balances);
    const after = new Map(balances.map((b) => [b.user_id, b.net]));
    for (const t of transfers) {
      after.set(t.from, after.get(t.from)! + t.amount);
      after.set(t.to, after.get(t.to)! - t.amount);
    }
    return { transfers, after: [...after.values()] };
  };

  it.each([[[0, 0]], [[500, -500]], [[700, -300, -400]], [[100, 200, -150, -150]], [[1, 1, 1, -3]]])(
    "clears %j in at most n-1 payments", (nets) => {
      const { transfers, after } = settle(nets);
      expect(after.every((n) => n === 0)).toBe(true);
      expect(transfers.length).toBeLessThan(nets.length);
    }
  );

  it.each([
    [[500, 400, -400, -300, -200], 3], // an exact pair, where largest-first takes 4
    [[600, 500, -300, -300, -400, -100], 4], // two sets of three, where largest-first takes 5
    [[0, 0, 0], 0],
  ])("clears %j in %i payments", (nets, fewest) => {
    const { transfers, after } = settle(nets);
    expect(after.every((n) => n === 0)).toBe(true);
    expect(transfers).toHaveLength(fewest);
  });

  it("matches the fewest payments found by trying every order of paying", () => {
    const fewest = (nets: number[]): number => {
      const [first, ...others] = nets.filter((n) => n !== 0);
      if (first === undefined) return 0;
      return 1 + Math.min(...others.flatMap((n, i) =>
        n * first < 0 ? [fewest(others.with(i, n + first))] : []));
    };
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let round = 0; round < 200; round++) {
      const nets = Array.from({ length: 2 + (round % 6) }, () => Math.floor(random() * 13) - 6);
      nets.push(-nets.reduce((a, b) => a + b, 0));
      const { transfers, after } = settle(nets);
      expect(after.every((n) => n === 0)).toBe(true);
      expect(transfers, JSON.stringify(nets)).toHaveLength(fewest(nets));
    }
  });

  it("still clears groups too big to search", () => {
    const nets = Array.from({ length: 30 }, (_, i) => (i + 1) * 100);
    nets.push(-nets.reduce((a, b) => a + b, 0));
    const { transfers, after } = settle(nets);
    expect(after.every((n) => n === 0)).toBe(true);
    expect(transfers).toHaveLength(30);
  });
});

describe("join codes", () => {
  it.each([
    "ABCD2345", "abcd 2345", "abcd-2345", " ABCD2345 ",
    "https://splitxpense.app/join/ABCD2345", "Join us! https://x.app/join/abcd2345?utm=1",
  ])("reads %j", (text) => expect(parseJoinCode(text)).toBe("ABCD2345"));

  it.each(["", "ABC", "ABCD234O", "https://x.app/join/", "ABCD23456"])(
    "rejects %j", (text) => expect(parseJoinCode(text)).toBeNull()
  );

  it("keeps group links and friend links apart", () => {
    expect(parseJoinCode("https://x.app/friends/ABCD2345", "friends")).toBe("ABCD2345");
    expect(parseJoinCode("abcd 2345", "friends")).toBe("ABCD2345");
    expect(parseJoinCode("https://x.app/friends/ABCD2345")).toBeNull();
    expect(parseJoinCode("https://x.app/join/ABCD2345", "friends")).toBeNull();
  });

  it("formats for reading", () => expect(formatJoinCode("ABCD2345")).toBe("ABCD 2345"));
});

describe("currencies", () => {
  it("reads exchange rates as typed", async () => {
    const { parseRate } = await import("@/lib/money");
    expect(parseRate("1.35")).toBe("1.35");
    expect(parseRate(" .0091 ")).toBe("0.0091");
    for (const bad of ["", "0", "0.000", "-1", "1e3", "abc", "1.2.3"]) expect(parseRate(bad)).toBeNull();
  });

  it("lists balances base currency first and suggests payments per currency", async () => {
    const { balanceList } = await import("@/lib/money");
    const { transfersByCurrency } = await import("@/lib/settle");
    expect(balanceList({ USD: 5, SGD: -3, EUR: 0, AUD: 1 }, "SGD")).toEqual([["SGD", -3], ["AUD", 1], ["USD", 5]]);
    expect(transfersByCurrency([
      { user_id: "a", nets: { SGD: 100, USD: -50 } },
      { user_id: "b", nets: { SGD: -100, USD: 50 } },
    ], "SGD")).toEqual([
      { from: "b", to: "a", amount: 100, currency: "SGD" },
      { from: "a", to: "b", amount: 50, currency: "USD" },
    ]);
  });
  it("converts amounts between currencies with different decimals, rounding to the nearest unit", async () => {
    const { convertAmount } = await import("@/lib/money");
    expect(convertAmount(12000, "JPY", "SGD", "0.0091")).toBe(10920);
    expect(convertAmount(10920, "SGD", "JPY", "109.89")).toBe(12000);
    expect(convertAmount(333, "JPY", "SGD", "0.0091")).toBe(303);
    expect(convertAmount(1, "USD", "SGD", "1.5")).toBe(2);
    expect(convertAmount(1, "IDR", "SGD", "0.000082")).toBeNull();
    expect(convertAmount(1_000_000_000_000, "USD", "SGD", "1.35")).toBeNull();
  });

  it("remembers the newest rate for each pair, and turns it around", async () => {
    const { lastRates } = await import("@/lib/settle");
    expect(lastRates([
      { from: "JPY", to: "SGD", rate: 0.009, date: "2026-12-01" },
      { from: "JPY", to: "SGD", rate: 0.0091, date: "2026-12-20" },
      { from: "IDR", to: "SGD", rate: 0.0000001, date: "2026-12-20" },
    ])).toEqual({
      "JPY>SGD": { rate: "0.0091", date: "2026-12-20" },
      "SGD>JPY": { rate: "109.89", date: "2026-12-20" },
      "IDR>SGD": { rate: "0.0000001", date: "2026-12-20" },
      "SGD>IDR": { rate: "10000000", date: "2026-12-20" },
    });
  });
});
