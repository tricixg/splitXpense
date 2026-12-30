import Link from "next/link";
import { Logo } from "@/components/Logo";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="topbar">
        <div>
          <Link href="/" className="brand"><Logo /></Link>
          <Link href="/account">Account</Link>
        </div>
      </header>
      <main className="page">{children}</main>
    </>
  );
}
