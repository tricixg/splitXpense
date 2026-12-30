"use client";

import { useOptimistic, useTransition } from "react";
import { saveTheme } from "@/app/actions";
import type { Theme } from "@/lib/theme";
import { useReady } from "@/lib/use-ready";

/** Sun and moon switch. Changes the colours at once, then remembers the choice on this device. */
export function ThemeToggle({ theme }: { theme: Theme }) {
  const ready = useReady();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(theme);

  function toggle() {
    if (pending) return;
    const next = shown === "dark" ? "light" : "dark";
    startTransition(async () => {
      setShown(next);
      document.documentElement.dataset.theme = next;
      try {
        await saveTheme(next);
      } catch {
        document.documentElement.dataset.theme = theme; // offline: back to what is saved
      }
    });
  }

  return (
    <button type="button" className="theme-toggle" role="switch" aria-checked={shown === "dark"}
      aria-label="Dark mode" disabled={!ready} onClick={toggle}>
      <span className="track" aria-hidden>
        <span className="knob" />
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
        </svg>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="M20 14.2A8.3 8.3 0 0 1 9.8 4 8.3 8.3 0 1 0 20 14.2Z" />
        </svg>
      </span>
    </button>
  );
}
