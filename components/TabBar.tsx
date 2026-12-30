"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Home", icon: "M3 11 12 3.5 21 11M5.5 9v11h13V9M10 20v-6h4v6" },
  { href: "/receipts/new", label: "Split receipt", icon: "M5.5 3v18l2.2-1.5L9.8 21l2.2-1.5 2.2 1.5 2.1-1.5 2.2 1.5V3zM9 8h6M9 12h6" },
  { href: "/groups/new", label: "New group", icon: "M12 5v14M5 12h14" },
  { href: "/account", label: "Account", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0" },
];

/** Bottom navigation on phones. Groups and receipts are opened from Home, so they count as Home. */
export function TabBar() {
  const pathname = usePathname();
  const active = TABS.find((tab) => tab.href === pathname)?.href ?? "/";
  return (
    <nav className="tabbar" aria-label="Main">
      <div>
        {TABS.map(({ href, label, icon }) => (
          <Link key={href} href={href}
            aria-current={href === pathname ? "page" : href === active ? "true" : undefined}>
            <TabIcon path={icon} />
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}

/** Lights up as soon as its tab is tapped, while the page is still loading. */
function TabIcon({ path }: { path: string }) {
  const { pending } = useLinkStatus();
  return (
    <span className="tab-icon" data-pending={pending || undefined}>
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={path} />
      </svg>
    </span>
  );
}
