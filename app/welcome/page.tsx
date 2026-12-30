import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { saveName } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { safeRelativeRedirectPath } from "@/lib/auth/safe-redirect";
import { getSession } from "@/lib/session";

export const metadata: Metadata = { title: "Welcome" };

export default async function WelcomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await getSession())) redirect("/login");
  const { next } = await searchParams;
  return (
    <main className="narrow">
      <h1 className="brand big">Welcome 👋</h1>
      <div className="card">
        <ActionForm action={saveName} submit="Continue" buttonClass="btn block"
          values={{ next: safeRelativeRedirectPath(typeof next === "string" ? next : "/") }}>
          <label>
            What should your friends see?
            <input name="name" autoComplete="name" maxLength={60} placeholder="Your name" required autoFocus />
          </label>
        </ActionForm>
      </div>
    </main>
  );
}
