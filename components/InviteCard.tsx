"use client";

import { useState } from "react";
import { formatJoinCode } from "@/lib/join-code";

export function InviteCard({ code, groupName, note }: {
  code: string;
  groupName: string;
  /** Replaces the usual line under the heading. */
  note?: string;
}) {
  const [message, setMessage] = useState("");

  async function share() {
    const url = `${window.location.origin}/join/${code}`;
    // Phones get the share sheet; on a computer copying is what people want.
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title: "SplitXpense", text: `Join “${groupName}” on SplitXpense`, url });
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
        <h2>Invite people</h2>
        <p className="muted">{note ?? "Share the link, or read out the code."}</p>
        <p className="code">{formatJoinCode(code)}</p>
      </div>
      <button type="button" className="btn" onClick={share}>Share invite link</button>
      <p className="done" role="status">{message}</p>
    </section>
  );
}
