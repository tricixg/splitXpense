import "server-only";
import { notFound } from "next/navigation";
import { requireProfile } from "@/lib/session";

export type Member = {
  user_id: string;
  display_name: string;
  role: "owner" | "member";
  active: boolean;
  /** Balance in the group's base currency. */
  net: number;
  /** Every currency this person has a balance in; zeros are left out. */
  nets: Record<string, number>;
};

/** True when someone has nothing left to settle in any currency. */
export const isSettled = (m: Pick<Member, "nets">) =>
  Object.values(m.nets).every((net) => Number(net) === 0);

/**
 * "group" is one people made. A receipt or an amount split without one gets a small group of its own,
 * of kind "receipt" or "expense".
 */
export type GroupKind = "group" | "receipt" | "expense";

/** A row of the signed-in user's groups. */
export type GroupRow = {
  id: string; name: string; emoji: string; currency: string; member_count: number; nets: Record<string, number>;
  kind: GroupKind; open_receipts: number;
};

/** For pages: every group the signed-in user is in, newest first. */
export async function loadMyGroups(path: string) {
  const session = await requireProfile(path);
  const { data, error } = await session.supabase.rpc("my_groups");
  if (error) throw new Error(error.message);
  return { ...session, rows: data as GroupRow[] };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID.test(value);

/** Loads a group the signed-in user belongs to, or shows "not found". */
export async function loadGroup(id: string, path = "") {
  if (!isUuid(id)) notFound();
  const session = await requireProfile(`/groups/${id}${path}`);
  const [group, balances] = await Promise.all([
    session.supabase.from("groups").select("id, name, emoji, currency, join_code, kind").eq("id", id).maybeSingle(),
    session.supabase.rpc("group_balances", { p_group: id }),
  ]);
  if (group.error) throw new Error(group.error.message);
  if (balances.error) throw new Error(balances.error.message);
  if (!group.data) notFound();
  const members = balances.data as Member[];
  const me = members.find((m) => m.user_id === session.userId);
  if (!me) notFound();
  return { ...session, group: { ...group.data, kind: group.data.kind as GroupKind }, members, me };
}

/** "You" for the viewer, otherwise the member's name. */
export function nameOf(members: Member[], viewerId: string) {
  const names = new Map(members.map((m) => [m.user_id, m.display_name]));
  return (id: string) => (id === viewerId ? "You" : (names.get(id) ?? "Someone"));
}
