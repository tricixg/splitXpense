import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/** The signed-in user, or null. Shared by everything rendered in one request. */
export const getSession = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return null;
  return { supabase, userId: data.claims.sub, email: String(data.claims.email ?? "") };
});

/** For pages: signed in and has told us their name. `path` is where to return afterwards. */
export async function requireProfile(path: string) {
  const session = await getSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(path)}`);
  const { data, error } = await session.supabase
    .from("profiles").select("display_name").eq("id", session.userId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.display_name) redirect(`/welcome?next=${encodeURIComponent(path)}`);
  return { ...session, displayName: data.display_name as string };
}
