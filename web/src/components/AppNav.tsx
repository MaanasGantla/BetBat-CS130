"use client";

import Link from "next/link";
import { usePathname, useParams } from "next/navigation";

function Tab({ href, label }: { href: string; label: string }) {
  const pathname = usePathname();
  const active = href === "/app" ? pathname === href : pathname.startsWith(href);

  return (
    <Link
      href={href}
      className={[
        "border-b-2 pb-3 pt-1 text-sm font-semibold transition-colors",
        active
          ? "border-violet-600 text-violet-400"
          : "border-transparent text-zinc-500 hover:text-zinc-100",
      ].join(" ")}
    >
      {label}
    </Link>
  );
}

export function AppNav() {
  const params = useParams<{ id?: string }>();

  return (
    <nav className="flex flex-wrap gap-6">
      <Tab href="/app" label="Groups" />
      {params?.id && (
        <Tab href={`/app/groups/${params.id}/stats`} label="Stats" />
      )}
      <Tab href="/app/profile" label="Profile" />
    </nav>
  );
}
