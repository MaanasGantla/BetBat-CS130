"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

function Tab({ href, label }: { href: string; label: string }) {
  const pathname = usePathname();
  const active = pathname === href;

  return (
    <Link
      href={href}
      className={[
        "rounded-lg px-3 py-2 text-sm font-semibold",
        active ? "bg-zinc-900 text-white" : "text-zinc-800 hover:bg-zinc-100",
      ].join(" ")}
    >
      {label}
    </Link>
  );
}

export function AppNav() {
  return (
    <nav className="flex flex-wrap gap-2">
      <Tab href="/app" label="Groups" />
      <Tab href="/app/stats" label="Stats" />
      <Tab href="/app/profile" label="Profile" />
    </nav>
  );
}