/**
 * Finds the group code in whatever someone pasted: the code in any case, with spaces or
 * dashes, or the whole invite link. Returns null if there is no code in it.
 */
export function parseJoinCode(text: string): string | null {
  const fromLink = /\/join\/([^/?#\s]+)/i.exec(text)?.[1];
  const code = (fromLink ?? text).replace(/[\s-]/g, "").toUpperCase();
  return /^[2-9A-HJKMNP-Z]{8}$/.test(code) ? code : null;
}

/** ABCD2345 → "ABCD 2345", easier to read out. */
export function formatJoinCode(code: string): string {
  return `${code.slice(0, 4)} ${code.slice(4)}`;
}
