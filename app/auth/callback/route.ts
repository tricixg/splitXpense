import { NextResponse } from "next/server";
import { safeRelativeRedirectPath } from "@/lib/auth/safe-redirect";
import { createClient } from "@/lib/supabase/server";

/**
 * Where every email link lands. Two kinds of link work:
 *  - `token_hash` (our templates in supabase/templates) opens in any browser or mail app.
 *  - `code` (Supabase's default templates) only opens in the browser that asked for it.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const next = safeRelativeRedirectPath(searchParams.get("next"));
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") === "recovery" ? "recovery" : "email";

  if (code || tokenHash) {
    const supabase = await createClient();
    const { error } = tokenHash
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      : await supabase.auth.exchangeCodeForSession(code!);
    if (!error) return NextResponse.redirect(new URL(next, origin));
    console.warn("[auth/callback] link rejected", error.code, error.message);
  }

  const login = new URL("/login", origin);
  login.searchParams.set("error", "link");
  if (next !== "/") login.searchParams.set("next", next);
  return NextResponse.redirect(login);
}
