/**
 * Runs `check` when this tab or app comes back to the front and, with `seconds`, that often while
 * it is there. Skipped while offline. Returns a function that stops it.
 */
export function pollWhileVisible(check: () => void, seconds?: number): () => void {
  const run = () => {
    if (document.visibilityState === "visible" && navigator.onLine) check();
  };
  document.addEventListener("visibilitychange", run);
  const timer = seconds ? setInterval(run, seconds * 1000) : undefined;
  return () => {
    document.removeEventListener("visibilitychange", run);
    clearInterval(timer);
  };
}
