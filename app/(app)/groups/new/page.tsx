import type { Metadata } from "next";
import { createGroup } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { EmojiPicker } from "@/components/EmojiPicker";
import { CURRENCIES } from "@/lib/money";
import { requireProfile } from "@/lib/session";

export const metadata: Metadata = { title: "New group" };

export default async function NewGroupPage() {
  await requireProfile("/groups/new");
  return (
    <>
      <h1>New group</h1>
      <div className="card">
        <ActionForm action={createGroup} submit="Create group" busy="Creating…" buttonClass="btn block">
          <label>
            Name
            <input name="name" maxLength={80} placeholder="Bali 2027" required autoFocus />
          </label>
          <EmojiPicker />
          <label>
            Currency
            <select name="currency" defaultValue="SGD">
              {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <small className="muted">Used for everything in this group. It can’t be changed later.</small>
          </label>
        </ActionForm>
      </div>
    </>
  );
}
