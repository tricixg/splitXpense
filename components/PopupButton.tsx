"use client";

import { useId, useRef } from "react";
import { useReady } from "@/lib/use-ready";

/** A button that opens its children in a popup. Escape, the cross or a tap outside closes it. */
export function PopupButton({ label, title, buttonClass = "btn", children }: {
  label: string;
  title: string;
  buttonClass?: string;
  children: React.ReactNode;
}) {
  const ready = useReady();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  return (
    <>
      <button type="button" className={buttonClass} disabled={!ready} aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}>
        {label}
      </button>
      {/* The content fills the dialog, so a click on the dialog itself is on the backdrop. */}
      <dialog ref={dialog} className="popup wide" aria-labelledby={heading}
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <div>
          <div className="head">
            <h2 id={heading}>{title}</h2>
            <button type="button" className="btn ghost sm" aria-label="Close" onClick={() => dialog.current?.close()}>✕</button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}
