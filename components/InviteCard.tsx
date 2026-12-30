"use client";

import { useState } from "react";
import { formatJoinCode } from "@/lib/join-code";

/** Invites people to a group or receipt. */
export function InviteCard({ code, groupName, note = "Share the link, or read out the code." }: {
  code: string;
  groupName: string;
  /** Replaces the usual line under the heading. */
  note?: string;
}) {
  return (
    <ShareCode code={code} path="/join" title="Invite people" button="Share invite link" note={note}
      text={`Join “${groupName}” on SplitXpense`} />
  );
}

/** A code to read out, and a button that shares the link `path`/`code`. */
export function ShareCode({ code, path, title, note, button, text }: {
  code: string;
  path: "/join" | "/friends";
  title: string;
  note: string;
  button: string;
  /** Sent along with the link. */
  text: string;
}) {
  const [message, setMessage] = useState("");

  async function share() {
    const url = `${window.location.origin}${path}/${code}`;
    // Phones get the share sheet; on a computer copying is what people want.
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title: "SplitXpense", text, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Link copied");
    } catch {
      setMessage(url);
    }
  }

  return (
    <section className="card invite">
      <div>
        <h2>{title}</h2>
        <p className="muted">{note}</p>
        <p className="code">{formatJoinCode(code)}</p>
      </div>
      <button type="button" className="btn" onClick={share}>{button}</button>
      <p className="done" role="status">{message}</p>
    </section>
  );
}
