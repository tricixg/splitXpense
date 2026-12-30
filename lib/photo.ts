/** Longest side sent for reading: small print stays sharp and the upload stays small. */
const MAX_SIDE = 2400;
const MAX_BYTES = 3_500_000;

/** Turns any photo the browser can open into an upright JPEG that fits in one request. */
export async function preparePhoto(file: File): Promise<{ blob: Blob; preview: string }> {
  const image = await createImageBitmap(file);
  const draw = (side: number) => {
    const scale = Math.min(1, side / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.fillStyle = "#fff"; // for see-through PNGs
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  };
  const full = draw(MAX_SIDE);
  for (const quality of [0.85, 0.6, 0.4]) {
    const blob = await new Promise<Blob | null>((done) => full.toBlob(done, "image/jpeg", quality));
    if (blob && blob.size <= MAX_BYTES) {
      return { blob, preview: draw(900).toDataURL("image/jpeg", 0.7) };
    }
  }
  throw new Error("photo too large");
}
