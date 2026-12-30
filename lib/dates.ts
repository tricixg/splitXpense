const format = new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** A date from the database, such as "2026-12-30", as "30 Dec 2026". */
export const formatDay = (date: string) => format.format(new Date(date));
