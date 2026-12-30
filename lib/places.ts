/** The most people an amount can be split between without a group. */
export const MAX_PLACES = 100;

/** One share of an amount split without a group; open until someone joins and takes it. */
export type Place = { place: number; amount: number; user_id: string | null };

/** In the address of the new expense page: no group, so friends join with a code. */
export const NO_GROUP = "none";
