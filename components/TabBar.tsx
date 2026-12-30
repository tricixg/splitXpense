"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Home", icon: "M3 11 12 3.5 21 11M5.5 9v11h13V9M10 20v-6h4v6" },
  { href: "/groups", label: "Groups", icon: "M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 19.5a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14a6.5 6.5 0 0 1 3.5 5.5" },
  { href: "/friends", label: "Friends", icon: "M10 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3.5 19.5a6.5 6.5 0 0 1 13 0M19 8v6M16 11h6" },
  { href: "/account", label: "Account", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0" },
];

/** The main thing to do here, so it stands out: raised in the middle of the tabs on phones, first in the sidebar. */
const SPLIT = { href: "/receipts/new", section: "/receipts/", label: "Split receipt", icon: "M5.5 3v18l2.2-1.5L9.8 21l2.2-1.5 2.2 1.5 2.1-1.5 2.2 1.5V3zM9 8h6M9 12h6" };

/** Main navigation: along the bottom on phones, in the sidebar on wider screens. A page inside a section, such as one group, lights up its tab too. */
export function TabBar({ requests }: {
  /** Friend requests waiting for an answer. */
  requests: number;
}) {
  const pathname = usePathname();
  const current = (href: string, section = `${href}/`) =>
    href === pathname ? "page" : pathname.startsWith(section) ? "true" : undefined;
  const tab = ({ href, label, icon }: (typeof TABS)[number]) => (
    <Link key={href} href={href} aria-current={current(href)}>
      <TabIcon path={icon} badge={href === "/friends" ? requests : 0} />
      {label}
      {href === "/friends" && requests > 0 && <span className="sr-only">, {requests} waiting</span>}
    </Link>
  );
  // In the page twice, with one always hidden, so that the keyboard follows the order on screen.
  const split = (where: "wide" | "phone") => (
    <Link href={SPLIT.href} className={`split ${where}`} aria-current={current(SPLIT.href, SPLIT.section)}>
      <TabIcon path={SPLIT.icon} badge={0} />
      {SPLIT.label}
    </Link>
  );
  return (
    <nav className="tabbar" aria-label="Main">
      <div>
        {split("wide")}
        {TABS.slice(0, 2).map(tab)}
        {split("phone")}
        {TABS.slice(2).map(tab)}
      </div>
    </nav>
  );
}

/** Lights up as soon as its tab is chosen, while the page is still loading. */
function TabIcon({ path, badge }: { path: string; badge: number }) {
  const { pending } = useLinkStatus();
  return (
    <span className="tab-icon" data-pending={pending || undefined}>
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={path} />
      </svg>
      {badge > 0 && <span className="badge" aria-hidden>{badge}</span>}
    </span>
  );
}
