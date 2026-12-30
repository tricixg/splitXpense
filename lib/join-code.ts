const LINKS = { join: /\/join\/([^/?#\s]+)/i, friends: /\/friends\/([^/?#\s]+)/i };

/**
 * Finds the group code (or friend code) in whatever someone pasted: the code in any case, with
 * spaces or dashes, or the whole link. Returns null if there is no code in it.
 */
export function parseJoinCode(text: string, link: keyof typeof LINKS = "join"): string | null {
  const fromLink = LINKS[link].exec(text)?.[1];
  const code = (fromLink ?? text).replace(/[\s-]/g, "").toUpperCase();
  return /^[2-9A-HJKMNP-Z]{8}$/.test(code) ? code : null;
}

/** ABCD2345 → "ABCD 2345", easier to read out. */
export function formatJoinCode(code: string): string {
  return `${code.slice(0, 4)} ${code.slice(4)}`;
}
