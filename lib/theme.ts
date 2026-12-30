import { cookies } from "next/headers";

export type Theme = "light" | "dark";

const COOKIE = "theme";

/** The look chosen on this device: light unless dark mode was turned on with the theme switch. */
export async function getTheme(): Promise<Theme> {
  return (await cookies()).get(COOKIE)?.value === "dark" ? "dark" : "light";
}

export async function setTheme(theme: Theme) {
  (await cookies()).set(COOKIE, theme, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
}
