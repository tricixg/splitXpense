"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import type { ActionResult } from "@/app/actions";
import { OFFLINE_ERROR, SERVER_ERROR } from "@/lib/errors";
import { clearRejected, rejectField, shake } from "@/lib/reject";
import { useReady } from "@/lib/use-ready";

type Props = {
  action: (form: FormData) => Promise<ActionResult>;
  submit: string;
  busy?: string;
  /** Extra values to send. */
  values?: Record<string, string>;
  /** More values, worked out when the form is sent. */
  extra?: () => Record<string, string>;
  /** For fields outside the form, which name it in their `form`. */
  id?: string;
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
  action, submit, busy = "Saving…", values, extra, id: formId, confirm, buttonClass = "btn", className = "form",
  withId, children,
}: Props) {
  const ready = useReady();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ error?: string; done?: string }>({});
  const id = useRef<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Every answer is a new object, so the same error twice shakes twice.
  useEffect(() => {
    if (!result.error || result.error === OFFLINE_ERROR || result.error === SERVER_ERROR) return;
    const fields = formRef.current?.querySelectorAll("input:not([type=hidden]), select") ?? [];
    // With several fields the error doesn't say which one is wrong, so shake the message.
    if (fields.length === 1) rejectField(fields[0]);
    else shake(formRef.current?.querySelector(".error"));
  }, [result]);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || (confirm && !window.confirm(confirm))) return;
    const form = new FormData(event.currentTarget);
    for (const [key, value] of Object.entries({ ...values, ...extra?.() })) form.set(key, value);
    if (withId) form.set("id", (id.current ??= crypto.randomUUID()));
    setResult({});
    clearRejected(event.currentTarget);
    startTransition(async () => {
      try {
        const outcome = await action(form);
        setResult(outcome ?? {});
      } catch (error) {
        unstable_rethrow(error);
        setResult({ error: OFFLINE_ERROR });
      }
    });
  }

  return (
    <form ref={formRef} id={formId} method="post" data-ready={ready} className={className} onSubmit={onSubmit}>
      {children}
      {result.error && <p className="error" role="alert">{result.error}</p>}
      {result.done && <p className="done" role="status">{result.done}</p>}
      <button type="submit" className={buttonClass} disabled={!ready || pending}>
        {pending ? busy : submit}
      </button>
    </form>
  );
}
