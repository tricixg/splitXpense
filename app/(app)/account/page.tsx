import type { Metadata } from "next";
import { saveName, savePassword, signOut } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { LegalLinks } from "@/components/LegalLinks";
import { PayLahButton } from "@/components/PayLahButton";
import { requireProfile } from "@/lib/session";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resetting = Boolean((await searchParams).reset);
  const { email, displayName } = await requireProfile(resetting ? "/account?reset=1" : "/account");
  return (
    <>
      <h1>Account</h1>
      <p className="muted">{email}</p>
      {resetting && <p className="callout">You’re signed in. Choose a new password below.</p>}
      <section className="card">
        <h2>Your name</h2>
        <ActionForm action={saveName} submit="Save name">
          <label>
            Shown to people in your groups
            <input name="name" defaultValue={displayName} maxLength={60} autoComplete="name" required />
          </label>
        </ActionForm>
      </section>
      <section className="card">
        <h2>Password</h2>
        <ActionForm action={savePassword} submit="Save password">
          <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
          <label>
            New password
            <input type="password" name="password" minLength={8} autoComplete="new-password" required
              autoFocus={resetting} />
            <small className="muted">At least 8 characters. Magic links keep working too.</small>
          </label>
          <label>
            Confirm new password
            <input type="password" name="confirm" autoComplete="new-password" required />
          </label>
        </ActionForm>
      </section>
      <PayLahButton />
      <ActionForm action={signOut} submit="Sign out" busy="Signing out…" buttonClass="btn ghost" />
      <LegalLinks />
    </>
  );
}
