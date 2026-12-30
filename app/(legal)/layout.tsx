import Link from "next/link";
import { LegalLinks } from "@/components/LegalLinks";
import { Logo } from "@/components/Logo";
import { LEGAL_UPDATED } from "@/lib/legal";

/** Readable signed in or out, so without the app's navigation. */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="topbar">
        <div><Link href="/" className="brand"><Logo /></Link></div>
      </header>
      <main className="page">
        <article className="legal">
          {children}
          <p className="muted">Last updated {LEGAL_UPDATED}</p>
        </article>
        <LegalLinks />
      </main>
    </>
  );
}
