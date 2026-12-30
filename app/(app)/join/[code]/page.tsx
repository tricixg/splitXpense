import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { joinGroup } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { parseJoinCode } from "@/lib/join-code";
import { requireProfile } from "@/lib/session";

export const metadata: Metadata = { title: "Join" };

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const raw = decodeURIComponent((await params).code);
  const code = parseJoinCode(raw);
  const { supabase } = await requireProfile(`/join/${encodeURIComponent(raw)}`);
  const { data, error } = code
    ? await supabase.rpc("preview_group", { p_code: code }).maybeSingle<{
        id: string; name: string; emoji: string; member_count: number; already_member: boolean; kind: string;
      }>()
    : { data: null, error: null };
  if (error) throw new Error(error.message);
  if (data?.already_member) redirect(`/groups/${data.id}`);

  if (!data || !code) {
    return (
      <div className="card empty">
        <h1>This invite doesn’t work</h1>
        <p className="muted">The code may have a typo or may have been replaced. Ask for a new link.</p>
        <Link href="/groups" className="btn">Go to my groups and receipts</Link>
      </div>
    );
  }
  const receipt = data.kind === "receipt";
  return (
    <div className="card empty">
      <p className="huge" aria-hidden>{data.emoji}</p>
      <h1>{data.name}</h1>
      <p className="muted">{data.member_count} {data.member_count === 1 ? "person" : "people"} {receipt ? "splitting this receipt" : "in this group"}</p>
      <ActionForm action={joinGroup} submit={receipt ? "Join receipt" : "Join group"} busy="Joining…" values={{ code }} />
    </div>
  );
}
