import Link from "next/link";
import { Logo } from "@/components/Logo";
import { TabBar } from "@/components/TabBar";
import { ThemeToggle } from "@/components/ThemeToggle";
import { getTheme } from "@/lib/theme";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app">
      <header className="topbar">
        <Link href="/" className="brand"><Logo /></Link>
        <TabBar />
        <ThemeToggle theme={await getTheme()} />
      </header>
      <main className="page">{children}</main>
    </div>
  );
}
