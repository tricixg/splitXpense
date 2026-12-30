import type { Metadata } from "next";
import Link from "next/link";
import { requestFriend } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { parseJoinCode } from "@/lib/join-code";
import { requireProfile } from "@/lib/session";

export const metadata: Metadata = { title: "Add friend" };

export default async function AddFriendPage({ params }: { params: Promise<{ code: string }> }) {
  const raw = decodeURIComponent((await params).code);
  const code = parseJoinCode(raw);
  const { supabase } = await requireProfile(`/friends/${encodeURIComponent(raw)}`);
  const { data, error } = code
    ? await supabase.rpc("preview_friend", { p_code: code }).maybeSingle<{
        display_name: string; status: "me" | "friend" | "sent" | "received" | "none";
      }>()
    : { data: null, error: null };
  if (error) throw new Error(error.message);

  if (!data || !code) {
    return (
      <div className="card empty">
        <h1>This friend code doesn’t work</h1>
        <p className="muted">
          It may have a typo or may have been replaced. If it’s the code of a group or receipt, enter it on the Groups page.
        </p>
        <Link href="/friends" className="btn">Go to friends</Link>
      </div>
    );
  }
  const name = data.display_name;
  const settled = {
    me: ["This is your own code", "Share it with friends so they can add you."],
    friend: [`You and ${name} are friends`, "You can add each other to groups."],
    sent: [`You’ve asked ${name}`, "You’ll be friends once they accept on their Friends page."],
  };
  if (data.status in settled) {
    const [title, line] = settled[data.status as keyof typeof settled];
    return (
      <div className="card empty">
        <h1>{title}</h1>
        <p className="muted">{line}</p>
        <Link href="/friends" className="btn">Go to friends</Link>
      </div>
    );
  }
  const received = data.status === "received";
  return (
    <div className="card empty">
      <p className="huge" aria-hidden>👋</p>
      <h1>{name}</h1>
      <p className="muted">{received ? `${name} asked to be your friend.` : `${name} has to accept your request.`} Friends can add each other to groups.</p>
      <ActionForm action={requestFriend} submit={received ? "Accept request" : "Send friend request"}
        busy="One moment…" values={{ code }} />
    </div>
  );
}
