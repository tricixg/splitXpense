import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { NewExpense, type How } from "@/components/NewExpense";
import { isUuid, loadGroup, loadMyGroups, nameOf } from "@/lib/groups";
import { NO_GROUP } from "@/lib/places";
import { canScan } from "@/lib/scan";

export const metadata: Metadata = { title: "New expense" };
/** Reading a photo of a long receipt can take most of a minute. */
export const maxDuration = 60;

export default async function NewExpensePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { group: asked, how, from: cameFrom } = await searchParams;
  const chosen = asked === NO_GROUP || isUuid(asked) ? asked : null;
  const from = isUuid(cameFrom) ? cameFrom : null;
  const start: How = how === "receipt" ? "receipt" : "amount";
  const { rows, userId } = await loadMyGroups(`/expenses/new?how=${start}${chosen ? `&group=${chosen}` : ""}${from ? `&from=${from}` : ""}`);
  // The group whose page this was opened from, which stays the way back if another is picked here.
  const origin = rows.find((g) => g.id === from && g.kind === "group");

  let baseCurrency = "SGD";
  let people = [{ user_id: userId, name: "You" }];
  if (chosen && chosen !== NO_GROUP) {
    const { group, members } = await loadGroup(chosen);
    // A receipt or amount on its own is already complete.
    if (group.kind !== "group") redirect("/expenses/new");
    const name = nameOf(members, userId);
    baseCurrency = group.currency;
    people = members.filter((m) => m.active).map((m) => ({ user_id: m.user_id, name: name(m.user_id) }));
  }
  return (
    <>
      {origin && <Link href={`/groups/${origin.id}`} className="back">← Back to {origin.name}</Link>}
      <h1>New expense</h1>
      <NewExpense chosen={chosen} from={origin?.id} startHow={start} baseCurrency={baseCurrency} people={people} viewerId={userId}
        scanning={canScan()}
        groups={rows.filter((g) => g.kind === "group")
          .map((g) => ({ id: g.id, name: g.name, emoji: g.emoji, size: g.member_count }))} />
    </>
  );
}
