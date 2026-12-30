import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { LegalLinks } from "@/components/LegalLinks";
import { Logo } from "@/components/Logo";
import { safeRelativeRedirectPath } from "@/lib/auth/safe-redirect";
import { getSession } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const next = safeRelativeRedirectPath(typeof params.next === "string" ? params.next : "/");
  if (await getSession()) redirect(next);

  return (
    <main className="narrow">
      <h1 className="brand big"><Logo /></h1>
      <p className="muted center">Share expenses with friends and see who owes whom.</p>
      {next.startsWith("/join/") && (
        <p className="callout">🎉 You have been invited to a group. Sign in or create an account to join it.</p>
      )}
      <AuthForm
        next={next}
        initialTab={params.signup ? "signup" : "signin"}
        initialError={params.error ? "That link has expired or was already used. Ask for a new one." : ""}
      />
      <p className="center"><Link href="/features">See what SplitXpense can do</Link></p>
      <LegalLinks />
    </main>
  );
}
