/**
 * Amounts are integers in the currency's minor unit everywhere except in text fields.
 */
export const CURRENCIES = [
  "SGD", "MYR", "USD", "EUR", "GBP", "AUD", "NZD", "CAD", "CHF", "CNY", "HKD", "IDR",
  "INR", "JPY", "KRW", "PHP", "THB", "TWD", "VND",
] as const;

export const MAX_AMOUNT = 1_000_000_000_000;

export function isCurrency(value: string): boolean {
  return (CURRENCIES as readonly string[]).includes(value);
}

export function currencyDecimals(currency: string): number {
  return (
    new Intl.NumberFormat("en-SG", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  );
}

export function formatMoney(minor: number, currency: string): string {
  return new Intl.NumberFormat("en-SG", { style: "currency", currency }).format(
    minor / 10 ** currencyDecimals(currency)
  );
}

/** Plain number for a text field, e.g. 1250 → "12.50". */
export function toInput(minor: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  return (minor / 10 ** decimals).toFixed(decimals);
}

/**
 * Reads what a person typed ("1,250.5") as minor units, without floating point.
 * Returns null for anything that isn't a clear, non-negative amount in this currency.
 */
export function parseAmount(text: string, currency: string): number | null {
  const decimals = currencyDecimals(currency);
  const trimmed = text.trim();
  // Commas only as thousands separators, so "12,50" is rejected rather than read as 1250.
  if (!/^(\d+|\d{1,3}(,\d{3})+)?(\.\d*)?$/.test(trimmed) || !/\d/.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.replace(/,/g, "").split(".");
  if (fraction.length > decimals) return null;
  const minor = Number(`${whole || "0"}${fraction.padEnd(decimals, "0")}`);
  return Number.isSafeInteger(minor) && minor <= MAX_AMOUNT ? minor : null;
}

/**
 * Reads an exchange rate ("1.3456"): a positive number with up to 10 decimals, kept as text so
 * the database stores exactly what was typed. Returns null for anything else.
 */
export function parseRate(text: string): string | null {
  const trimmed = text.trim().replace(/,/g, "");
  if (!/^\d{1,10}(\.\d{1,10})?$|^\.\d{1,10}$/.test(trimmed)) return null;
  const normal = trimmed.startsWith(".") ? `0${trimmed}` : trimmed;
  return Number(normal) > 0 ? normal : null;
}

/** A rate as plain digits, for a text field: 0.0091, never 9.1e-3. */
export function rateText(rate: number): string {
  return Number(rate.toPrecision(12)).toFixed(10).replace(/\.?0+$/, "");
}

/**
 * What an amount is worth in another currency, rounded to the nearest minor unit, without floating
 * point. `rate` comes from parseRate. Returns null when the result is zero or too large.
 */
export function convertAmount(minor: number, from: string, to: string, rate: string): number | null {
  const [whole, fraction = ""] = rate.split(".");
  const top = BigInt(minor) * BigInt(whole + fraction) * BigInt(10 ** currencyDecimals(to));
  const bottom = BigInt(10) ** BigInt(fraction.length + currencyDecimals(from));
  const result = Number((top * BigInt(2) + bottom) / (bottom * BigInt(2)));
  return result > 0 && result <= MAX_AMOUNT ? result : null;
}

/** Balances per currency, base currency first, then alphabetical; zeros left out. */
export function balanceList(nets: Record<string, number>, base: string): [string, number][] {
  return Object.entries(nets)
    .map(([currency, net]) => [currency, Number(net)] as [string, number])
    .filter(([, net]) => net !== 0)
    .sort(([a], [b]) => (a === base ? -1 : b === base ? 1 : a.localeCompare(b)));
}

/**
 * What someone is owed and what they owe over several groups, per currency. The two sides are kept
 * apart: being owed by one group doesn't pay for what is owed to another.
 */
export function totalBalances(groups: { nets: Record<string, number> }[]) {
  const owed: Record<string, number> = {};
  const owing: Record<string, number> = {};
  for (const { nets } of groups) {
    for (const [currency, value] of Object.entries(nets)) {
      const net = Number(value);
      const side = net > 0 ? owed : owing;
      if (net !== 0) side[currency] = (side[currency] ?? 0) + Math.abs(net);
    }
  }
  return { owed, owing };
}
