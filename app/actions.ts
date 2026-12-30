"use server";

import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { safeRelativeRedirectPath } from "@/lib/auth/safe-redirect";
import { GROUP_EMOJIS, isCategory } from "@/lib/categories";
import { PASSWORD_MISMATCH, SERVER_ERROR } from "@/lib/errors";
import { isUuid } from "@/lib/groups";
import { parseJoinCode } from "@/lib/join-code";
import { convertAmount, currencyDecimals, isCurrency, parseAmount, parseRate } from "@/lib/money";
import { photoType } from "@/lib/photo-type";
import { openItems, parseReceipt, splitReceipt, type ReceiptDraft } from "@/lib/receipt";
import { fetchReceipt } from "@/lib/receipts";
import { canScan, readReceipt, type Scan } from "@/lib/scan";
import { getSession } from "@/lib/session";
import { MAX_NIGHTS, parseStay, STAY_SPLITS, stayShares, type Stay, type StayDraft } from "@/lib/stay";
import { fetchStay } from "@/lib/stays";
import { SPLIT_MODES, allocate, computeSplits, type SplitMode } from "@/lib/split";
import { MAX_PLACES } from "@/lib/places";
import { setTheme, type Theme } from "@/lib/theme";

export type ActionResult = { error?: string; done?: string } | void;

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
/** The people ticked in FriendChoices, or null if the form was tampered with. */
function chosenFriends(form: FormData): string[] | null {
  const ids = form.getAll("friend");
  return ids.length <= 1000 && ids.every(isUuid) ? ids : null;
}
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
  return { error: SERVER_ERROR };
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

export async function saveTheme(theme: Theme) {
  await setTheme(theme === "dark" ? "dark" : "light");
  refresh();
}

export async function savePassword(form: FormData): Promise<ActionResult> {
  const session = await getSession();
  if (!session) redirect("/login");
  const password = String(form.get("password") ?? "");
  if (password.length < 8) return { error: "Use at least 8 characters" };
  if (password !== String(form.get("confirm") ?? "")) return { error: PASSWORD_MISMATCH };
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
  const friends = chosenFriends(form);
  if (!friends) return { error: SERVER_ERROR };
  const result = await call<string>("create_group", {
    p_name: name,
    p_emoji: GROUP_EMOJIS.includes(emoji) ? emoji : "🧾",
    p_currency: currency,
    p_friends: friends,
  });
  if (result.error) return { error: result.error };
  redirect(`/groups/${result.data}`);
}

/** The "enter a code" box: goes to the same confirmation page an invite link opens. */
export async function openInvite(form: FormData): Promise<ActionResult> {
  const code = parseJoinCode(text(form, "code"));
  if (!code) return { error: "Codes have 8 letters and numbers, like ABCD 2345" };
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
  if (user === session?.userId) redirect("/groups");
  refresh();
}

export async function deleteGroup(form: FormData): Promise<ActionResult> {
  const result = await call("delete_group", { p_group: text(form, "group") });
  if (result.error) return { error: result.error };
  redirect("/groups");
}

// --- Friends -----------------------------------------------------------------

/** The "add a friend" box: goes to the same confirmation page a friend link opens. */
export async function openFriendCode(form: FormData): Promise<ActionResult> {
  const code = parseJoinCode(text(form, "code"), "friends");
  if (!code) return { error: "Codes have 8 letters and numbers, like ABCD 2345" };
  redirect(`/friends/${code}`);
}

/** Sends a request, or accepts the one its owner already sent. */
export async function requestFriend(form: FormData): Promise<ActionResult> {
  const result = await call("request_friend", { p_code: text(form, "code") });
  if (result.error) return { error: result.error };
  revalidatePath("/", "layout"); // the number of requests on the tab
  redirect("/friends");
}

export async function acceptFriend(form: FormData): Promise<ActionResult> {
  const result = await call("accept_friend", { p_user: text(form, "user") });
  if (result.error) return { error: result.error };
  refresh();
}

/** Also declines a request, or withdraws one. */
export async function removeFriend(form: FormData): Promise<ActionResult> {
  const result = await call("remove_friend", { p_user: text(form, "user") });
  if (result.error) return { error: result.error };
  refresh();
}

export async function rotateFriendCode(): Promise<ActionResult> {
  const result = await call("rotate_friend_code", {});
  if (result.error) return { error: result.error };
  refresh();
  return { done: "New code created. The old code and link no longer work." };
}

export async function addFriendsToGroup(form: FormData): Promise<ActionResult> {
  const friends = chosenFriends(form);
  if (!friends) return { error: SERVER_ERROR };
  if (friends.length === 0) return { error: "Choose at least one friend" };
  const result = await call("add_friends_to_group", { p_group: text(form, "group"), p_users: friends });
  if (result.error) return { error: result.error };
  refresh();
  return { done: "Added" };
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

export type OpenExpenseInput = Pick<
  ExpenseInput, "id" | "isNew" | "description" | "category" | "amount" | "paidBy" | "currency" | "date"
> & {
  /** How many people share it, including those who haven't joined yet. */
  places: number;
};

/** Saves an amount split without a group: equal places that people take as they join. */
export async function saveOpenExpense(input: OpenExpenseInput): Promise<ActionResult> {
  const currency = String(input.currency);
  if (!isCurrency(currency)) return { error: "Choose a currency" };
  const description = String(input.description).trim();
  if (!description || description.length > 120) return { error: "Say what the expense was for" };
  const amount = parseAmount(String(input.amount), currency);
  if (!amount) return { error: "Enter an amount" };
  if (!isDate(String(input.date))) return { error: "Choose a date" };
  if (!isUuid(input.id) || !isUuid(input.paidBy) || !isCategory(input.category)) return { error: SERVER_ERROR };
  const { places } = input;
  if (!Number.isInteger(places) || places < 2 || places > MAX_PLACES) {
    return { error: `Choose between 2 and ${MAX_PLACES} people` };
  }
  if (amount < places) return { error: "The amount is too small to split between that many people" };
  const result = await call<string>("save_open_expense", {
    p_id: input.id,
    p_is_new: Boolean(input.isNew),
    p_description: description,
    p_category: input.category,
    p_amount: amount,
    p_currency: currency,
    p_paid_by: input.paidBy,
    p_spent_on: input.date,
    p_places: allocate(amount, Array<number>(places).fill(1)),
  });
  if (result.error) return { error: result.error };
  redirect(`/groups/${result.data}`);
}

export type StayInput = StayDraft & {
  groupId: string;
  id: string;
  isNew: boolean;
  /** The version being changed, so nobody's nights are overwritten unseen. */
  version: number | null;
  description: string;
  paidBy: string;
  date: string;
};

async function writeStay(
  input: Pick<StayInput, "groupId" | "id" | "isNew" | "version" | "description" | "paidBy" | "date" | "currency">,
  stay: Stay
) {
  return call("save_stay", {
    p_group: input.groupId,
    p_id: input.id,
    p_is_new: input.isNew,
    p_version: input.version,
    p_description: input.description,
    p_amount: stay.total,
    p_currency: input.currency,
    p_paid_by: input.paidBy,
    p_check_in: input.date,
    p_nights: stay.nights,
    p_split: stay.split,
    p_fee: stay.fee,
    p_prices: stay.prices,
    p_guests: stay.guests,
    // The shares are worked out here, not taken from the browser.
    p_splits: stayShares(stay).map((s) => ({ ...s, weight: null })),
  });
}

const isNights = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length <= MAX_NIGHTS && value.every((n) => Number.isInteger(n));

export async function saveStay(input: StayInput): Promise<ActionResult> {
  if (
    ![input?.description, input?.amount, input?.fee, input?.date, input?.currency].every((s) => typeof s === "string") ||
    !isUuid(input.groupId) || !isUuid(input.id) || !isUuid(input.paidBy) || !STAY_SPLITS.includes(input.split) ||
    !(input.version === null || Number.isInteger(input.version)) ||
    !(input.prices === null || (Array.isArray(input.prices) && input.prices.length <= MAX_NIGHTS &&
      input.prices.every((p) => typeof p === "string"))) ||
    !Array.isArray(input.guests) || input.guests.length > 200 ||
    !input.guests.every((g) => isUuid(g?.user_id) && isNights(g.nights))
  ) {
    return { error: "Something went wrong. Please try again." };
  }
  if (!isCurrency(input.currency)) return { error: "Choose a currency" };
  const description = input.description.trim();
  if (!description || description.length > 120) return { error: "Say where you are staying" };
  if (!isDate(input.date)) return { error: "Choose a check-in date" };
  const parsed = parseStay(input);
  if (!parsed.ok) return { error: parsed.error };
  const result = await writeStay({ ...input, isNew: Boolean(input.isNew), description }, parsed.stay);
  if (result.error) return { error: result.error };
  redirect(input.isNew ? `/groups/${input.groupId}` : `/groups/${input.groupId}/stays/${input.id}`);
}

/** Changes only the viewer's own nights, keeping everyone else's as they are now. */
export async function saveMyNights(id: string, nights: number[]): Promise<ActionResult> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!isNights(nights)) return { error: "Something went wrong. Please try again." };
  const found = await fetchStay(id);
  if (!found) return { error: "This stay was deleted, or you are not part of it" };
  const { stay } = found;
  if (nights.some((n) => n < 0 || n >= stay.nights)) {
    return { error: "The number of nights was just changed. Reload the page and try again." };
  }
  const guests = stay.guests.filter((g) => g.user_id !== session.userId);
  if (nights.length > 0) {
    guests.push({ user_id: session.userId, nights: [...new Set(nights)].sort((a, b) => a - b) });
  }
  if (guests.length === 0) return { error: "Someone has to stay at least one night" };
  const result = await writeStay({ ...found, isNew: false }, { ...stay, guests });
  if (result.error) return { error: result.error };
  refresh();
  return { done: "Saved. Everyone’s balances are updated." };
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

/** One ticked line on the settle up page. With `payIn`, it was paid in that currency at `rate`. */
export type PaymentDraft = {
  id: string; from: string; to: string; currency: string; amount: string; payIn?: string; rate?: string;
};

/** Saves every ticked payment, or none of them. */
export async function recordPayments(form: FormData): Promise<ActionResult> {
  const group = text(form, "group");
  if (!isDate(text(form, "date"))) return { error: "Choose a date" };
  let drafts: PaymentDraft[];
  try {
    drafts = JSON.parse(text(form, "payments"));
  } catch {
    return { error: SERVER_ERROR };
  }
  if (!Array.isArray(drafts) || drafts.length === 0) return { error: "Tick at least one payment" };

  const payments = [];
  for (const draft of drafts) {
    const { id, from, to } = draft ?? {};
    const currency = String(draft?.currency);
    if (![id, from, to].every(isUuid) || !isCurrency(currency)) return { error: SERVER_ERROR };
    const amount = parseAmount(String(draft.amount), currency);
    if (!amount) return { error: `Check the ${currency} amount` };
    let paid = {};
    if (draft.payIn && draft.payIn !== currency) {
      if (!isCurrency(draft.payIn)) return { error: "Choose a currency" };
      const rate = parseRate(String(draft.rate ?? ""));
      const paidAmount = rate && convertAmount(amount, currency, draft.payIn, rate);
      if (!paidAmount) return { error: `Check the ${currency} rate` };
      paid = { paid_amount: paidAmount, paid_currency: draft.payIn, paid_rate: rate };
    }
    payments.push({ id, from, to, amount, currency, ...paid });
  }
  const result = await call("record_settlements", {
    p_group: group, p_payments: payments, p_paid_on: text(form, "date"),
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

// --- Receipts ----------------------------------------------------------------

/** Reads a photo of a receipt for the form. The photo is not kept. */
export async function scanReceipt(form: FormData): Promise<{ scan: Scan } | { error: string }> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canScan()) return { error: "Reading photos isn’t set up yet. Type the items in below." };
  const photo = form.get("photo");
  const bytes = photo instanceof File ? Buffer.from(await photo.arrayBuffer()) : null;
  const type = bytes && photoType(bytes);
  if (!type) return { error: "Choose a photo of the receipt" };
  const currency = text(form, "currency");
  const allowed = await call("start_receipt_scan", {});
  if (allowed.error) return { error: allowed.error };
  try {
    const scan = await readReceipt(
      { data: bytes.toString("base64"), type }, isCurrency(currency) ? currency : "SGD"
    );
    return scan
      ? { scan }
      : { error: "No receipt could be read in that photo. Try a sharper one, or type the items in." };
  } catch (error) {
    console.error("[actions] scanReceipt failed", error instanceof Error ? error.message : error);
    return { error: "The photo couldn’t be read right now. Try again, or type the items in." };
  }
}

const isPeople = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= 200 && value.every(isUuid);

export type ReceiptInput = ReceiptDraft & {
  id: string;
  isNew: boolean;
  /** Left out for a receipt of its own. */
  groupId?: string;
  paidBy: string;
  /** Who can claim items of a new receipt; left out for everyone in the group. */
  people?: string[];
};

export async function saveReceipt(input: ReceiptInput): Promise<ActionResult> {
  const session = await getSession();
  if (!session) redirect("/login");
  const strings = [input?.title, input?.date, input?.currency, input?.service, input?.tax, input?.discount, input?.rounding];
  if (
    !strings.every((s) => typeof s === "string") || !isUuid(input.id) || !isUuid(input.paidBy) ||
    (input.groupId !== undefined && !isUuid(input.groupId)) ||
    (input.people !== undefined && !isPeople(input.people)) || !isCategory(input.category) ||
    !Array.isArray(input.items) || input.items.length > 200 ||
    !input.items.every((i) =>
      isUuid(i?.id) && [i.name, i.quantity, i.amount].every((s) => typeof s === "string"))
  ) {
    return { error: "Something went wrong. Please try again." };
  }
  const title = input.title.trim();
  if (!title || title.length > 80) return { error: "Say where the receipt is from" };
  if (!isCurrency(input.currency)) return { error: "Choose a currency" };
  if (!isDate(input.date)) return { error: "Choose a date" };
  const parsed = parseReceipt(input);
  if (!parsed.ok) return { error: parsed.error };

  const result = await call("save_receipt", {
    p_group: input.groupId ?? null,
    p_id: input.id,
    p_is_new: Boolean(input.isNew),
    p_title: title,
    p_category: input.category,
    p_currency: input.currency,
    p_paid_by: input.paidBy,
    p_spent_on: input.date,
    p_service: parsed.charges.service,
    p_tax: parsed.charges.tax,
    p_discount: parsed.charges.discount,
    p_rounding: parsed.charges.rounding,
    p_items: parsed.items,
    p_people: input.people ?? null,
  });
  if (result.error) return { error: result.error };
  redirect(`/receipts/${input.id}`);
}

/** Changes who can claim items; null is everyone in the group. */
export async function saveReceiptPeople(receipt: string, people: string[] | null): Promise<ActionResult> {
  if (!isUuid(receipt) || !(people === null || isPeople(people))) return { error: SERVER_ERROR };
  const result = await call("set_receipt_people", { p_receipt: receipt, p_people: people });
  refresh();
  if (result.error) return { error: result.error };
}

/** Sets how many of an item these people had; 0 takes their claim away. */
export async function claimItem(
  receipt: string, item: string, users: string[], shares: number
): Promise<ActionResult> {
  if (
    !isUuid(receipt) || !isUuid(item) || !Array.isArray(users) || users.length > 200 ||
    !users.every(isUuid) || typeof shares !== "number" || !(shares >= 0 && shares <= 999)
  ) {
    return { error: "Something went wrong. Please try again." };
  }
  const result = await call("claim_item", {
    p_receipt: receipt, p_item: item, p_users: users, p_shares: shares,
  });
  refresh();
  if (result.error) return { error: result.error };
}

/** Saves the receipt as an expense, with shares worked out here from the saved claims. */
export async function finishReceipt(form: FormData): Promise<ActionResult> {
  const found = await fetchReceipt(text(form, "receipt"));
  if (!found) return { error: "This receipt was deleted, or you are not part of it" };
  const { receipt, items, claims } = found;
  const split = splitReceipt(items, claims, receipt);
  if (openItems(items, split).length > 0) {
    refresh();
    return { error: "Some items haven’t been claimed yet" };
  }
  // Only finish what the person was looking at: someone may have changed a claim since.
  const result = await call("finish_receipt", {
    p_receipt: receipt.id,
    p_version: Number(text(form, "version")) || 0,
    p_splits: split.people
      .filter((p) => p.total !== 0)
      .map((p) => ({ user_id: p.user_id, amount: p.total, weight: null })),
  });
  refresh();
  if (result.error) return { error: result.error };
}

export async function reopenReceipt(form: FormData): Promise<ActionResult> {
  const result = await call("reopen_receipt", { p_receipt: text(form, "receipt") });
  refresh();
  if (result.error) return { error: result.error };
}

export async function deleteReceipt(form: FormData): Promise<ActionResult> {
  const result = await call("delete_receipt", { p_receipt: text(form, "receipt") });
  if (result.error) return { error: result.error };
  redirect(form.has("group") ? `/groups/${text(form, "group")}` : "/groups");
}
