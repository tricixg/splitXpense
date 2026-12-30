import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { joinGroup } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import type { GroupKind } from "@/lib/groups";
import { parseJoinCode } from "@/lib/join-code";
import { formatMoney } from "@/lib/money";
import { requireProfile } from "@/lib/session";

export const metadata: Metadata = { title: "Join" };

const JOIN: Record<GroupKind, string> = {
  group: "Join group", receipt: "Join and pick my items", expense: "Join expense",
};

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const raw = decodeURIComponent((await params).code);
  const code = parseJoinCode(raw);
  const { supabase } = await requireProfile(`/join/${encodeURIComponent(raw)}`);
  const { data, error } = code
    ? await supabase.rpc("preview_group", { p_code: code }).maybeSingle<{
        id: string; name: string; emoji: string; member_count: number; already_member: boolean; currency: string;
        kind: GroupKind; payer: string | null; total: number | null; share: number | null;
      }>()
    : { data: null, error: null };
  if (error) throw new Error(error.message);
  if (data?.already_member) redirect(`/groups/${data.id}`);

  if (!data || !code) {
    return (
      <div className="card empty">
        <h1>This invite doesn’t work</h1>
        <p className="muted">The code may have a typo or may have been replaced. Ask for a new link.</p>
        <Link href="/groups" className="btn">Go to my groups</Link>
      </div>
    );
  }
  return (
    <div className="card empty">
      <p className="huge" aria-hidden>{data.emoji}</p>
      <h1>{data.name}</h1>
      {data.kind !== "group" && data.total !== null && (
        <p>{data.payer ?? "Someone"} paid {formatMoney(data.total, data.currency)} and wants to split it.</p>
      )}
      {data.share !== null && <p><strong className="each">Your share is {formatMoney(data.share, data.currency)}</strong></p>}
      <p className="muted">{data.member_count} {data.member_count === 1 ? "person" : "people"} {data.kind === "group" ? "in this group" : "joined so far"}</p>
      <ActionForm action={joinGroup} submit={JOIN[data.kind]} busy="Joining…" values={{ code }} />
      {data.kind !== "group" && <p className="muted">You’ll only see this {data.kind}, not anyone’s groups.</p>}
    </div>
  );
}
