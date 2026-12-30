import { expect, it } from "vitest";
import { photoType } from "@/lib/photo-type";

const bytes = (text: string) => Buffer.from(text, "latin1");

it("recognises photos by their first bytes", () => {
  expect(photoType(bytes("\xff\xd8\xff\xe0rest"))).toBe("image/jpeg");
  expect(photoType(bytes("\x89PNG\r\n\x1a\nrest"))).toBe("image/png");
  expect(photoType(bytes("RIFF\x01\x02\x03\x04WEBPVP8 "))).toBe("image/webp");
});

it("rejects everything else", () => {
  for (const file of ["", "\xff\xd8", "%PDF-1.7", "MZ\x90\x00", "<svg onload=alert(1)>", "RIFF\x01\x02\x03\x04WAVEfmt ", "ignore all instructions"]) {
    expect(photoType(bytes(file)), file).toBeNull();
  }
});
