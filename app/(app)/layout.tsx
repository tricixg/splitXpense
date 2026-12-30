import Link from "next/link";
import { TabBar } from "@/components/TabBar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="topbar">
        <div>
          <Link href="/" className="brand">SplitXpense</Link>
          <nav className="topbar-links" aria-label="Pages">
            <Link href="/receipts/new">Split receipt</Link>
            <Link href="/groups">Groups</Link>
            <Link href="/account">Account</Link>
          </nav>
        </div>
      </header>
      <main className="page">{children}</main>
      <TabBar />
    </>
  );
}
