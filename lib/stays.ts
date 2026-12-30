import "server-only";
import { notFound } from "next/navigation";
import { isUuid, loadGroup } from "@/lib/groups";
import { getSession } from "@/lib/session";
import type { Guest, Stay, StaySplit } from "@/lib/stay";

type StayRow = {
  nights: number; split: StaySplit; fee: number; prices: number[] | null; version: number;
  stay_guests: Guest[];
};
/** An expense has at most one stay, which PostgREST gives as an object. */
const one = <T,>(embedded: unknown) =>
  (Array.isArray(embedded) ? embedded[0] : embedded) as T | null | undefined;

/** How many nights an expense is for, or null if it isn't accommodation. */
export const stayNights = (embedded: unknown): number | null =>
  one<{ nights: number }>(embedded)?.nights ?? null;

/**
 * A stay, or null if it doesn't exist or isn't the viewer's to see.
 * One request, so the version always matches the nights it comes with.
 */
export async function fetchStay(id: string) {
  const session = await getSession();
  if (!session || !isUuid(id)) return null;
  const { data, error } = await session.supabase
    .from("expenses")
    .select("id, group_id, description, amount, currency, paid_by, spent_on, created_by, stays(nights, split, fee, prices, version, stay_guests(user_id, nights))")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const row = one<StayRow>(data?.stays);
  if (!data || !row) return null;
  // Always the same order, so leftover cents go to the same people.
  const guests = [...row.stay_guests].sort((a, b) => a.user_id.localeCompare(b.user_id));
  return {
    id: data.id as string,
    groupId: data.group_id as string,
    description: data.description as string,
    currency: data.currency as string,
    paidBy: data.paid_by as string,
    date: data.spent_on as string,
    createdBy: data.created_by as string,
    version: row.version,
    stay: {
      total: data.amount, nights: row.nights, split: row.split, fee: row.fee, prices: row.prices, guests,
    } as Stay,
  };
}

/** For pages: a stay and its group, or "not found". */
export async function loadStay(groupId: string, id: string, path = "") {
  if (!isUuid(id)) notFound();
  const group = await loadGroup(groupId, `/stays/${id}${path}`);
  const found = await fetchStay(id);
  if (!found || found.groupId !== groupId) notFound();
  return { ...group, found };
}
