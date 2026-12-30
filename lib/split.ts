import { parseAmount } from "@/lib/money";

export const SPLIT_MODES = ["equal", "exact", "percent", "shares"] as const;
export type SplitMode = (typeof SPLIT_MODES)[number];

export type Split = { user_id: string; amount: number; weight: number | null };
export type SplitResult = { ok: true; splits: Split[] } | { ok: false; error: string };

/**
 * Divides `total` in proportion to `weights` so the parts always add up exactly.
 * Leftover cents go to the largest fractions first, then in list order.
 */
export function allocate(total: number, weights: number[]): number[] {
  // Integer weights and BigInt keep this exact for any amount we accept.
  return allocateExact(total, weights.map((w) => BigInt(Math.round(w * 10_000))));
}

/** The same, for weights worked out as whole numbers of any size. */
export function allocateExact(total: number, scaled: bigint[]): number[] {
  const sum = scaled.reduce((a, b) => a + b, BigInt(0));
  if (sum <= BigInt(0)) throw new Error("allocate: weights must add up to more than zero");
  const parts = scaled.map((w, index) => {
    const product = BigInt(total) * w;
    return { index, amount: Number(product / sum), remainder: product % sum };
  });
  let left = total - parts.reduce((a, p) => a + p.amount, 0);
  const byRemainder = [...parts].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1
  );
  for (const part of byRemainder) {
    if (left <= 0) break;
    part.amount += 1;
    left -= 1;
  }
  return parts.map((p) => p.amount);
}

/** "33.3" → 33.3; blank → 0; more than 4 decimals or anything else → null. */
function parseWeight(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return 0;
  if (!/^\d{1,6}(\.\d{0,4})?$/.test(trimmed)) return null;
  return Number(trimmed);
}

/**
 * Turns the expense form into shares. `people` are the ones included, each with the text
 * typed next to their name (ignored for equal splits).
 */
export function computeSplits(
  total: number,
  mode: SplitMode,
  people: { user_id: string; input: string }[],
  currency: string
): SplitResult {
  if (people.length === 0) return { ok: false, error: "Choose at least one person" };

  if (mode === "equal") {
    const amounts = allocate(total, people.map(() => 1));
    return {
      ok: true,
      splits: people.map((p, i) => ({ user_id: p.user_id, amount: amounts[i], weight: null })),
    };
  }

  if (mode === "exact") {
    const splits: Split[] = [];
    for (const p of people) {
      const amount = p.input.trim() === "" ? 0 : parseAmount(p.input, currency);
      if (amount === null) return { ok: false, error: "Check the amounts" };
      if (amount > 0) splits.push({ user_id: p.user_id, amount, weight: null });
    }
    if (splits.reduce((a, s) => a + s.amount, 0) !== total) {
      return { ok: false, error: "The amounts must add up to the total" };
    }
    return { ok: true, splits };
  }

  const weighted: { user_id: string; weight: number }[] = [];
  for (const p of people) {
    const weight = parseWeight(p.input);
    if (weight === null) {
      return { ok: false, error: mode === "percent" ? "Check the percentages" : "Check the shares" };
    }
    if (weight > 0) weighted.push({ user_id: p.user_id, weight });
  }
  const sum = weighted.reduce((a, w) => a + Math.round(w.weight * 10_000), 0);
  if (mode === "percent" && sum !== 1_000_000) {
    return { ok: false, error: "The percentages must add up to 100" };
  }
  if (sum === 0) return { ok: false, error: "Give at least one person a share" };
  const amounts = allocate(total, weighted.map((w) => w.weight));
  return {
    ok: true,
    splits: weighted.map((w, i) => ({ user_id: w.user_id, amount: amounts[i], weight: w.weight })),
  };
}
