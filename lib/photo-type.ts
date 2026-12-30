export type PhotoType = "image/jpeg" | "image/png" | "image/webp";

/** What a file really is, from its first bytes. The type a browser sends along can be made up. */
export function photoType(bytes: Uint8Array): PhotoType | null {
  const has = (at: number, ...signature: number[]) => signature.every((byte, i) => bytes[at + i] === byte);
  if (has(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (has(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (has(0, 0x52, 0x49, 0x46, 0x46) && has(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp"; // RIFF….WEBP
  return null;
}
