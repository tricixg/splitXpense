import Link from "next/link";
import { TabBar } from "@/components/TabBar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="topbar">
        <div>
          <Link href="/" className="brand">SplitXpense</Link>
          <Link href="/account" className="topbar-account">Account</Link>
        </div>
      </header>
      <main className="page">{children}</main>
      <TabBar />
    </>
  );
}
