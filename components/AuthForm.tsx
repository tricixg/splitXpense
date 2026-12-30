"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { OFFLINE_ERROR, PASSWORD_MISMATCH } from "@/lib/errors";
import { clearRejected, rejectField } from "@/lib/reject";
import { createClient } from "@/lib/supabase/client";
import { useReady } from "@/lib/use-ready";

type Tab = "signin" | "signup";
type Method = "link" | "password";
type Sent = "link" | "confirm" | "reset";

const SENT_TEXT: Record<Sent, string> = {
  link: "We sent a sign-in link to",
  confirm: "To finish creating your account, open the link we sent to",
  reset: "If there is an account, we sent a password reset link to",
};

/** The fields to mark for each error. Others, like a lost connection, are not about what was typed. */
const REJECTED: Record<string, string> = {
  invalid_credentials: "[name=email], [name=password]",
  otp_disabled: "[name=email]",
  email_not_confirmed: "[name=email]",
  email_address_invalid: "[name=email]",
  user_already_exists: "[name=email]",
  weak_password: "[name=password]",
};

/** Supabase's messages, reworded where they would confuse people. */
function explain(error: { code?: string; message: string }): string {
  switch (error.code) {
    case "otp_disabled":
      return "There is no account for that email yet. Choose “Create account”.";
    case "invalid_credentials":
      return "Wrong email or password. If you have never set a password, use a magic link.";
    case "email_not_confirmed":
      return "Confirm your email first: open the link we sent you, or ask for a magic link.";
    case "user_already_exists":
      return "You already have an account. Sign in instead.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "Too many emails or attempts. Wait a little and try again.";
    default:
      return error.message;
  }
}

export function AuthForm({ next, initialTab, initialError }: { next: string; initialTab: Tab; initialError: string }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [method, setMethod] = useState<Method>("link");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [sent, setSent] = useState<Sent | null>(null);
  const [error, setError] = useState(initialError);
  const ready = useReady();
  const [busy, setBusy] = useState(false);

  const form = useRef<HTMLFormElement>(null);
  const reject = (fields: string) => form.current?.querySelectorAll(fields).forEach(rejectField);

  /** For a new attempt, or another way to sign in. */
  function clearError() {
    setError("");
    clearRejected(form.current);
  }

  const callback = (path: string) =>
    `${window.location.origin}/auth/callback?next=${encodeURIComponent(path)}`;

  async function run(work: () => Promise<{ error?: { code?: string; message: string } | null; sent?: Sent }>) {
    if (busy) return;
    setBusy(true);
    clearError();
    try {
      const result = await work();
      if (result.error) {
        setError(explain(result.error));
        const fields = REJECTED[result.error.code ?? ""];
        if (fields) reject(fields);
      }
      else if (result.sent) setSent(result.sent);
      else {
        window.location.assign(next);
        return; // stay busy until the page changes
      }
    } catch {
      setError(OFFLINE_ERROR);
    }
    setBusy(false);
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (tab === "signup" && method === "password" && password !== repeat) {
      clearError();
      setError(PASSWORD_MISMATCH);
      return reject("[name=confirm]");
    }
    void run(async () => {
      const { auth } = createClient();
      const address = email.trim();
      const data = tab === "signup" ? { display_name: name.trim() } : undefined;

      if (method === "link") {
        const { error } = await auth.signInWithOtp({
          email: address,
          options: { emailRedirectTo: callback(next), shouldCreateUser: tab === "signup", data },
        });
        return { error, sent: "link" };
      }
      if (tab === "signin") return auth.signInWithPassword({ email: address, password });

      const { data: created, error } = await auth.signUp({
        email: address,
        password,
        options: { emailRedirectTo: callback(next), data },
      });
      // No session yet means Supabase wants the email address confirmed first.
      return { error, sent: created.session ? undefined : "confirm" };
    });
  }

  function forgotPassword() {
    if (!email.trim()) {
      setError("Enter your email first, then choose “Forgot password?”");
      return reject("[name=email]");
    }
    void run(async () => {
      const { error } = await createClient().auth.resetPasswordForEmail(email.trim(), {
        redirectTo: callback("/account?reset=1"),
      });
      return { error, sent: "reset" };
    });
  }

  if (sent) {
    return (
      <div className="card form enter" role="status">
        <h2>Check your email 📬</h2>
        <p>{SENT_TEXT[sent]} <strong>{email.trim()}</strong>.</p>
        <p className="muted">
          Nothing after a minute? Look in spam.
          {sent === "confirm" && " If you already have an account, sign in instead."}
        </p>
        <button type="button" className="btn ghost" onClick={() => setSent(null)}>Back</button>
      </div>
    );
  }

  return (
    <form ref={form} method="post" data-ready={ready} className="card form" onSubmit={onSubmit}>
      <div className="seg">
        {(["signin", "signup"] as const).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => { setTab(t); clearError(); }}>
            {t === "signin" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>
      {tab === "signup" && (
        <label>
          Your name
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name"
            maxLength={60} placeholder="What friends call you" required />
        </label>
      )}
      <label>
        Email
        <input type="email" name="email" value={email} onChange={(e) => setEmail(e.target.value)}
          autoComplete="email" placeholder="you@example.com" required />
      </label>
      {method === "password" && (
        <label>
          Password
          <input type="password" name="password" value={password} onChange={(e) => setPassword(e.target.value)}
            autoComplete={tab === "signup" ? "new-password" : "current-password"}
            minLength={tab === "signup" ? 8 : undefined} required />
          {tab === "signup" && <small className="muted">At least 8 characters</small>}
        </label>
      )}
      {method === "password" && tab === "signup" && (
        <label>
          Confirm password
          <input type="password" name="confirm" value={repeat} onChange={(e) => setRepeat(e.target.value)}
            autoComplete="new-password" required />
        </label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="btn block" disabled={!ready || busy}>
        {busy ? "One moment…"
          : method === "link" ? "Email me a magic link"
          : tab === "signin" ? "Sign in" : "Create account"}
      </button>
      {tab === "signup" && (
        <small className="muted">
          By creating an account you agree to the <Link href="/terms">terms</Link> and{" "}
          <Link href="/privacy">privacy policy</Link>.
        </small>
      )}
      <div className="links">
        <button type="button" className="link" onClick={() => {
          setMethod(method === "link" ? "password" : "link");
          clearError();
        }}>
          {method === "link" ? "Use a password instead" : "Use a magic link instead"}
        </button>
        {method === "password" && tab === "signin" && (
          <button type="button" className="link" onClick={forgotPassword} disabled={busy}>
            Forgot password?
          </button>
        )}
      </div>
    </form>
  );
}
