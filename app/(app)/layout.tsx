import Link from "next/link";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { fetchFriends } from "@/lib/friends";
import { getTheme } from "@/lib/theme";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Only a hint, so the page still opens if this can't be loaded.
  const requests = await fetchFriends().then((f) => f.received.length, () => 0);
  return (
    <>
      <header className="topbar">
        <div>
          <Link href="/" className="brand"><Logo /></Link>
          <nav>
            <Link href="/friends">
              Friends
              {requests > 0 && <span className="badge" aria-label={`, ${requests} waiting`}>{requests}</span>}
            </Link>
            <Link href="/account">Account</Link>
            <ThemeToggle theme={await getTheme()} />
          </nav>
        </div>
      </header>
      <main className="page">{children}</main>
    </>
  );
}
