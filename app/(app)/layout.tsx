import Link from "next/link";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="topbar">
        <div>
          <Link href="/" className="brand">SplitXpense</Link>
          <Link href="/account">Account</Link>
        </div>
      </header>
      <main className="page">{children}</main>
    </>
  );
}
