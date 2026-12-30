const SHAKE = [0, -10, 10, -6, 6, -3, 0].map((x) => ({ transform: `translateX(${x}px)` }));

/** Shakes something once, every time it is called, unless the person asked for less motion. */
export function shake(element: Element | null | undefined) {
  if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  element.animate(SHAKE, { duration: 360, easing: "ease-out" });
}

/** Shakes a field and turns it red until it is changed. */
export function rejectField(field: Element | null | undefined) {
  if (!field) return;
  field.setAttribute("aria-invalid", "true");
  field.addEventListener("input", () => field.removeAttribute("aria-invalid"), { once: true });
  shake(field);
}

/** Takes the red off every field in a form, for a new attempt. */
export function clearRejected(form: Element | null | undefined) {
  form?.querySelectorAll("[aria-invalid]").forEach((field) => field.removeAttribute("aria-invalid"));
}
