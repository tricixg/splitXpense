import Link from "next/link";

export default function NotFound() {
  return (
    <main className="narrow">
      <div className="card empty">
        <h1>Not found</h1>
        <p className="muted">It may have been deleted, or you may not be in this group any more.</p>
        <Link href="/groups" className="btn">Go to my groups</Link>
      </div>
    </main>
  );
}
