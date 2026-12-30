export const CATEGORIES = [
  { id: "food", emoji: "🍜", label: "Food & drinks" },
  { id: "groceries", emoji: "🛒", label: "Groceries" },
  { id: "transport", emoji: "🚕", label: "Transport" },
  { id: "travel", emoji: "✈️", label: "Travel & stays" },
  { id: "home", emoji: "🏠", label: "Home & bills" },
  { id: "fun", emoji: "🎟️", label: "Fun" },
  { id: "shopping", emoji: "🛍️", label: "Shopping" },
  { id: "health", emoji: "💊", label: "Health" },
  { id: "other", emoji: "🧾", label: "Other" },
] as const;

export const isCategory = (id: string) => CATEGORIES.some((c) => c.id === id);
export const categoryEmoji = (id: string) => CATEGORIES.find((c) => c.id === id)?.emoji ?? "🧾";

export const GROUP_EMOJIS = ["🏝️", "🏠", "🍜", "🎉", "💞", "🚗", "⛰️", "🧾"];
