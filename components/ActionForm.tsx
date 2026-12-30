"use client";

import { useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import type { ActionResult } from "@/app/actions";
import { useReady } from "@/lib/use-ready";

type Props = {
  action: (form: FormData) => Promise<ActionResult>;
  submit: string;
  busy?: string;
  /** Extra values to send. */
  values?: Record<string, string>;
  /** Asks this first; for anything that can't be undone. */
  confirm?: string;
  buttonClass?: string;
  className?: string;
  /** Sends an `id` that stays the same across retries, so nothing is saved twice. */
  withId?: boolean;
  children?: React.ReactNode;
};

/** A form for a server action: keeps what was typed on errors and says what happened. */
export function ActionForm({
  action, submit, busy = "Saving…", values, confirm, buttonClass = "btn", className = "form",
  withId, children,
}: Props) {
  const ready = useReady();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ error?: string; done?: string }>({});
  const id = useRef<string | null>(null);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || (confirm && !window.confirm(confirm))) return;
    const form = new FormData(event.currentTarget);
    for (const [key, value] of Object.entries(values ?? {})) form.set(key, value);
    if (withId) form.set("id", (id.current ??= crypto.randomUUID()));
    setResult({});
    startTransition(async () => {
      try {
        const outcome = await action(form);
        setResult(outcome ?? {});
      } catch (error) {
        unstable_rethrow(error);
        setResult({ error: "Could not reach the server. Check your connection and try again." });
      }
    });
  }

  return (
    <form method="post" data-ready={ready} className={className} onSubmit={onSubmit}>
      {children}
      {result.error && <p className="error" role="alert">{result.error}</p>}
      {result.done && <p className="done" role="status">{result.done}</p>}
      <button type="submit" className={buttonClass} disabled={!ready || pending}>
        {pending ? busy : submit}
      </button>
    </form>
  );
}
