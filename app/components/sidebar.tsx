"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icons";

const NAV: [string, string, IconName][] = [
  ["/", "New event", "upload"],
  ["/events", "Events", "calendar"],
  ["/demo", "Guided demo", "play"],
  ["/api/health", "System status", "pulse"],
];

/** Real destinations only: no placeholder links. Collapses to icons on small screens. */
export default function Sidebar() {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <aside className="sticky top-0 flex h-screen w-16 shrink-0 flex-col bg-lav py-6 md:w-60">
      <Link href="/" className="flex items-center gap-2 px-4 md:px-6">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brass text-sm font-bold text-white">B&amp;B</span>
        <span className="hidden text-lg font-semibold text-basil md:block">Basil &amp; Brass</span>
      </Link>
      <nav className="mt-10 space-y-1">
        {NAV.map(([href, label, icon]) => (
          <Link
            key={href}
            href={href}
            className={`relative flex items-center gap-3 px-5 py-3 text-sm md:px-7 ${active(href) ? "font-semibold text-brass" : "text-basil hover:text-brass"}`}
          >
            {active(href) && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-brass" />}
            <Icon name={icon} />
            <span className="hidden md:inline">{label}</span>
          </Link>
        ))}
      </nav>
      <p className="mt-auto hidden px-7 text-xs leading-relaxed text-muted md:block">
        Talks to guests and the host only. Never contacts the caterer.
      </p>
    </aside>
  );
}
