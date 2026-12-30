import Link from "next/link";
import { Logo } from "@/components/Logo";
import { TabBar } from "@/components/TabBar";
import { ThemeToggle } from "@/components/ThemeToggle";
import { getTheme } from "@/lib/theme";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="topbar">
        <div>
          <Link href="/" className="brand"><Logo /></Link>
          <nav aria-label="Pages">
            <Link href="/receipts/new">Split receipt</Link>
            <Link href="/groups">Groups</Link>
            <Link href="/account">Account</Link>
            <ThemeToggle theme={await getTheme()} />
          </nav>
        </div>
      </header>
      <main className="page">{children}</main>
      <TabBar />
    </>
  );
}
