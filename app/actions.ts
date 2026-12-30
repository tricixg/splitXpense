"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { safeRelativeRedirectPath } from "@/lib/auth/safe-redirect";
import { GROUP_EMOJIS, isCategory } from "@/lib/categories";
import { isUuid } from "@/lib/groups";
import { parseJoinCode } from "@/lib/join-code";
import { currencyDecimals, isCurrency, parseAmount, parseRate } from "@/lib/money";
import { getSession } from "@/lib/session";
import { SPLIT_MODES, computeSplits, type SplitMode } from "@/lib/split";

export type ActionResult = { error?: string; done?: string } | void;

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const isDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

/**
 * Calls a database function as the signed-in user. The functions do the permission checks;
 * P0001 marks messages written for users, anything else is logged and kept generic.
 */
async function call<T = unknown>(name: string, args: Record<string, unknown>) {
  const session = await getSession();
  if (!session) redirect("/login");
  const { data, error } = await session.supabase.rpc(name, args);
  if (!error) return { data: data as T };
  if (error.code === "P0001") return { error: error.message };
  console.error(`[actions] ${name} failed`, error.code, error.message);
  return { error: "Something went wrong. Please try again." };
}

async function groupCurrency(groupId: string): Promise<string | null> {
  const session = await getSession();
  if (!session || !isUuid(groupId)) return null;
  const { data } = await session.supabase
    .from("groups").select("currency").eq("id", groupId).maybeSingle();
  return data?.currency ?? null;
}

// --- Account ---------------------------------------------------------------

export async function signOut() {
  const session = await getSession();
  await session?.supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}

export async function saveName(form: FormData): Promise<ActionResult> {
  const result = await call("set_display_name", { p_name: text(form, "name") });
  if (result.error) return { error: result.error };
  if (form.has("next")) redirect(safeRelativeRedirectPath(text(form, "next")));
  refresh();
  return { done: "Name saved" };
}

export async function savePassword(form: FormData): Promise<ActionResult> {
  const session = await getSession();
  if (!session) redirect("/login");
  const password = String(form.get("password") ?? "");
  if (password.length < 8) return { error: "Use at least 8 characters" };
  const { error } = await session.supabase.auth.updateUser({ password });
  if (error) return { error: error.message };
  return { done: "Password saved. You can now sign in with it." };
}

// --- Groups ----------------------------------------------------------------

export async function createGroup(form: FormData): Promise<ActionResult> {
  const name = text(form, "name");
  const currency = text(form, "currency");
  if (!name || name.length > 80) return { error: "Give the group a name of up to 80 characters" };
  if (!isCurrency(currency)) return { error: "Choose a currency" };
  const emoji = text(form, "emoji");
  const result = await call<string>("create_group", {
    p_name: name,
    p_emoji: GROUP_EMOJIS.includes(emoji) ? emoji : "🧾",
    p_currency: currency,
  });
  if (result.error) return { error: result.error };
  redirect(`/groups/${result.data}`);
}

/** The "enter a code" box: goes to the same confirmation page an invite link opens. */
export async function openInvite(form: FormData): Promise<ActionResult> {
  const code = parseJoinCode(text(form, "code"));
  if (!code) return { error: "Group codes have 8 letters and numbers, like ABCD 2345" };
  redirect(`/join/${code}`);
}

export async function joinGroup(form: FormData): Promise<ActionResult> {
  const result = await call<string>("join_group", { p_code: text(form, "code") });
  if (result.error) return { error: result.error };
  redirect(`/groups/${result.data}`);
}

export async function updateGroup(form: FormData): Promise<ActionResult> {
  const name = text(form, "name");
  const emoji = text(form, "emoji");
  if (!name || name.length > 80) return { error: "Give the group a name of up to 80 characters" };
  const result = await call("update_group", {
    p_group: text(form, "group"),
    p_name: name,
    p_emoji: GROUP_EMOJIS.includes(emoji) ? emoji : "🧾",
  });
  if (result.error) return { error: result.error };
  refresh();
  return { done: "Saved" };
}

export async function rotateCode(form: FormData): Promise<ActionResult> {
  const result = await call("rotate_join_code", { p_group: text(form, "group") });
  if (result.error) return { error: result.error };
  refresh();
  return { done: "New code created. The old code and link no longer work." };
}

export async function removeMember(form: FormData): Promise<ActionResult> {
  const session = await getSession();
  const user = text(form, "user");
  const result = await call("remove_member", { p_group: text(form, "group"), p_user: user });
  if (result.error) return { error: result.error };
  if (user === session?.userId) redirect("/");
  refresh();
}

export async function deleteGroup(form: FormData): Promise<ActionResult> {
  const result = await call("delete_group", { p_group: text(form, "group") });
  if (result.error) return { error: result.error };
  redirect("/");
}

// --- Expenses and payments ---------------------------------------------------

export type ExpenseInput = {
  groupId: string;
  id: string;
  isNew: boolean;
  description: string;
  category: string;
  amount: string;
  paidBy: string;
  mode: SplitMode;
  currency: string;
  date: string;
  people: { user_id: string; input: string }[];
};

export async function saveExpense(input: ExpenseInput): Promise<ActionResult> {
  const currency = String(input.currency);
  if (!isCurrency(currency)) return { error: "Choose a currency" };
  const description = String(input.description).trim();
  if (!description || description.length > 120) return { error: "Say what the expense was for" };
  const amount = parseAmount(String(input.amount), currency);
  if (!amount) return { error: "Enter an amount" };
  if (!isDate(String(input.date))) return { error: "Choose a date" };
  if (
    !isUuid(input.id) || !isUuid(input.paidBy) || !SPLIT_MODES.includes(input.mode) ||
    !isCategory(input.category) || !Array.isArray(input.people) || input.people.length > 200 ||
    !input.people.every((p) => isUuid(p?.user_id) && typeof p.input === "string")
  ) {
    return { error: "Something went wrong. Please try again." };
  }
  // The shares are worked out here, not taken from the browser.
  const split = computeSplits(amount, input.mode, input.people, currency);
  if (!split.ok) return { error: split.error };

  const result = await call("save_expense", {
    p_group: input.groupId,
    p_id: input.id,
    p_is_new: Boolean(input.isNew),
    p_description: description,
    p_category: input.category,
    p_amount: amount,
    p_currency: currency,
    p_paid_by: input.paidBy,
    p_split_mode: input.mode,
    p_spent_on: input.date,
    p_splits: split.splits,
  });
  if (result.error) return { error: result.error };
  redirect(`/groups/${input.groupId}`);
}

export async function deleteExpense(form: FormData): Promise<ActionResult> {
  const group = text(form, "group");
  const result = await call("delete_expense", { p_group: group, p_id: text(form, "expense") });
  if (result.error) return { error: result.error };
  redirect(`/groups/${group}`);
}

export async function recordPayment(form: FormData): Promise<ActionResult> {
  const group = text(form, "group");
  const currency = text(form, "currency");
  if (!isCurrency(currency)) return { error: "Choose a currency" };
  const amount = parseAmount(text(form, "amount"), currency);
  if (!amount) return { error: "Enter an amount" };
  if (!isDate(text(form, "date"))) return { error: "Choose a date" };
  const result = await call("record_settlement", {
    p_group: group,
    p_id: text(form, "id"),
    p_from: text(form, "from"),
    p_to: text(form, "to"),
    p_amount: amount,
    p_currency: currency,
    p_paid_on: text(form, "date"),
  });
  if (result.error) return { error: result.error };
  redirect(`/groups/${group}`);
}

export async function deletePayment(form: FormData): Promise<ActionResult> {
  const result = await call("delete_settlement", {
    p_group: text(form, "group"),
    p_id: text(form, "payment"),
  });
  if (result.error) return { error: result.error };
  refresh();
}

/** Turns everyone's balance in one currency into the group's base currency. */
export async function convertBalances(form: FormData): Promise<ActionResult> {
  const group = text(form, "group");
  const base = await groupCurrency(group);
  if (!base) return { error: "You are not a member of this group" };
  const from = text(form, "from");
  if (!isCurrency(from) || from === base) return { error: "Choose a currency to convert" };
  const rate = parseRate(text(form, "rate"));
  if (!rate) return { error: `Enter how many ${base} one ${from} is worth` };
  if (!isDate(text(form, "date"))) return { error: "Choose a date" };
  const result = await call("convert_balances", {
    p_group: group,
    p_id: text(form, "id"),
    p_from: from,
    p_rate: rate,
    p_scale: currencyDecimals(base) - currencyDecimals(from),
    p_on: text(form, "date"),
  });
  if (result.error) return { error: result.error };
  redirect(`/groups/${group}`);
}

export async function deleteConversion(form: FormData): Promise<ActionResult> {
  const result = await call("delete_conversion", {
    p_group: text(form, "group"),
    p_id: text(form, "conversion"),
  });
  if (result.error) return { error: result.error };
  refresh();
}
