import "server-only";
import { notFound } from "next/navigation";
import { isUuid, loadGroup } from "@/lib/groups";
import type { Charges, Claim, ReceiptItem } from "@/lib/receipt";
import { getSession, requireProfile } from "@/lib/session";

export type Receipt = {
  id: string; group_id: string; title: string; category: string; currency: string; paid_by: string;
  spent_on: string; version: number; expense_id: string | null;
  /** Who can claim items; null is everyone in the group. */
  people: string[] | null;
} & Charges;

/**
 * A receipt with its items and claims, or null if it doesn't exist or isn't the viewer's to see.
 * One request, so the version always matches the claims it comes with.
 */
export async function fetchReceipt(id: string) {
  const session = await getSession();
  if (!session || !isUuid(id)) return null;
  const { data, error } = await session.supabase
    .from("receipts")
    .select("id, group_id, title, category, currency, paid_by, spent_on, service, tax, discount, rounding, version, expense_id, people, receipt_items(id, name, quantity, amount, position, receipt_claims(item_id, user_id, shares))")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const { receipt_items, ...receipt } = data;
  const rows = [...receipt_items].sort((a, b) => a.position - b.position);
  return {
    receipt: receipt as Receipt,
    items: rows.map(({ id, name, quantity, amount }): ReceiptItem => ({ id, name, quantity, amount })),
    claims: rows.flatMap((row) => row.receipt_claims as Claim[]),
  };
}

/** The receipt an expense came from. An expense has at most one, which PostgREST gives as an object. */
export function linkedReceipt(embedded: unknown): string | null {
  const row = (Array.isArray(embedded) ? embedded[0] : embedded) as { id: string } | null | undefined;
  return row?.id ?? null;
}

/** For pages: a receipt and its group, or "not found". */
export async function loadReceipt(id: string, path = "") {
  if (!isUuid(id)) notFound();
  await requireProfile(`/receipts/${id}${path}`);
  const found = await fetchReceipt(id);
  if (!found) notFound();
  const group = await loadGroup(found.receipt.group_id);
  return { ...group, ...found };
}
