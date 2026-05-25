"use client";

import Link from "next/link";
import { usePathname, useParams } from "next/navigation";

function Tab({ href, label }: { href: string; label: string }) {
  const pathname = usePathname();
  // We consider it active if the pathname starts with href, EXCEPT for /app which is an exact match
  const active = href === "/app" ? pathname === href : pathname.startsWith(href);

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
  const params = useParams<{ id?: string }>();

  return (
    <nav className="flex flex-wrap gap-2">
      <Tab href="/app" label="Groups" />
      {params?.id && (
        <Tab href={`/app/groups/${params.id}/stats`} label="Stats" />
      )}
      <Tab href="/app/profile" label="Profile" />
    </nav>
  );
}