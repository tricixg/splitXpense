import type { Metadata } from "next";
import Link from "next/link";
import { addFriend } from "@/app/actions";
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
        display_name: string; is_me: boolean; already_friend: boolean;
      }>()
    : { data: null, error: null };
  if (error) throw new Error(error.message);

  if (!data || !code) {
    return (
      <div className="card empty">
        <h1>This friend code doesn’t work</h1>
        <p className="muted">
          It may have a typo or may have been replaced. If it’s the code of a group or receipt, enter it on the home page.
        </p>
        <Link href="/friends" className="btn">Go to friends</Link>
      </div>
    );
  }
  if (data.is_me || data.already_friend) {
    return (
      <div className="card empty">
        <h1>{data.is_me ? "This is your own code" : `You and ${data.display_name} are friends`}</h1>
        <p className="muted">
          {data.is_me ? "Share it with friends so they can add you." : "You can add each other to groups."}
        </p>
        <Link href="/friends" className="btn">Go to friends</Link>
      </div>
    );
  }
  return (
    <div className="card empty">
      <p className="huge" aria-hidden>👋</p>
      <h1>{data.display_name}</h1>
      <p className="muted">Once you’re friends, you can add each other to groups.</p>
      <ActionForm action={addFriend} submit="Add friend" busy="Adding…" values={{ code }} />
    </div>
  );
}
