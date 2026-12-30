import Link from "next/link";
import { Logo } from "@/components/Logo";
import { TabBar } from "@/components/TabBar";
import { ThemeToggle } from "@/components/ThemeToggle";
import { fetchFriends } from "@/lib/friends";
import { getTheme } from "@/lib/theme";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Only a hint, so the page still opens if this can't be loaded.
  const requests = await fetchFriends().then((f) => f.received.length, () => 0);
  return (
    <div className="app">
      <header className="topbar">
        <Link href="/" className="brand"><Logo /></Link>
        <TabBar requests={requests} />
        <ThemeToggle theme={await getTheme()} />
      </header>
      <main className="page">{children}</main>
    </div>
  );
}
