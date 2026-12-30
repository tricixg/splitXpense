import type { Metadata } from "next";
import { acceptFriend, openFriendCode, removeFriend, rotateFriendCode } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { ShareCode } from "@/components/ShareCode";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { fetchFriends } from "@/lib/friends";
import { requireProfile } from "@/lib/session";

export const metadata: Metadata = { title: "Friends" };

export default async function FriendsPage() {
  const { supabase, displayName } = await requireProfile("/friends");
  const [code, { friend: friends, sent, received }] = await Promise.all([supabase.rpc("my_friend_code"), fetchFriends()]);
  if (code.error) throw new Error(code.error.message);

  return (
    <>
      <RefreshOnFocus />
      <h1>Friends</h1>

      {received.length > 0 && (
        <section className="card">
          <h2>Friend requests</h2>
          <ul className="list">
            {received.map((f) => (
              <li key={f.user_id} className="item">
                <span className="grow">{f.display_name}</span>
                <ActionForm action={removeFriend} submit="Decline" busy="…" className="" buttonClass="btn ghost sm"
                  values={{ user: f.user_id }} />
                <ActionForm action={acceptFriend} submit="Accept" busy="…" className="" buttonClass="btn sm"
                  values={{ user: f.user_id }} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <ShareCode code={code.data as string} path="/friends" title="Your friend code" button="Share friend link"
        text={`Add ${displayName} as a friend on SplitXpense`}
        note="Friends use it to send you a request. Once you accept, you can add each other to groups." />

      <section className="card">
        <h2>Add a friend</h2>
        <ActionForm action={openFriendCode} submit="Next" busy="Checking…" className="form inline">
          <label>
            <span className="muted">Enter their code or paste their link</span>
            <input name="code" placeholder="ABCD 2345" autoComplete="off" autoCapitalize="characters" required />
          </label>
        </ActionForm>
      </section>

      <section className="card">
        <h2>Your friends</h2>
        {friends.length === 0 ? (
          <p className="muted">Nobody yet. Share your code, or enter a friend’s.</p>
        ) : (
          <ul className="list">
            {friends.map((f) => (
              <li key={f.user_id} className="item">
                <span className="grow">{f.display_name}</span>
                <ActionForm action={removeFriend} submit="Remove" busy="…" className="" buttonClass="btn ghost sm"
                  confirm={`Remove ${f.display_name} from your friends? You both stay in the groups you share. If they still have your code they can ask again, unless you replace it.`}
                  values={{ user: f.user_id }} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {sent.length > 0 && (
        <section className="card">
          <h2>Waiting for an answer</h2>
          <ul className="list">
            {sent.map((f) => (
              <li key={f.user_id} className="item">
                <span className="grow">{f.display_name}</span>
                <ActionForm action={removeFriend} submit="Cancel" busy="…" className="" buttonClass="btn ghost sm"
                  values={{ user: f.user_id }} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <ActionForm action={rotateFriendCode} submit="Replace my code and link" busy="Replacing…" buttonClass="btn ghost"
        confirm="Create a new friend code? The current code and link will stop working. Your friends stay." />
    </>
  );
}
