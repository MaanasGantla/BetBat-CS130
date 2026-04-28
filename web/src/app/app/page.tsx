import Link from "next/link";

const demoGroups = [
  { id: "group-1", name: "Roommates", members: 5, openMarkets: 2 },
  { id: "group-2", name: "CS130 Team 11", members: 6, openMarkets: 1 },
  { id: "group-3", name: "Friends in Soccer", members: 9, openMarkets: 0 },
];

export default function GroupDashboardPage() {
  return (
    <div className="relative">
      <div className="mb-4">
        <h1 className="text-2xl font-extrabold">Your groups</h1>
        <p className="mt-1 text-sm text-zinc-700">pick a group to see its markets</p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {demoGroups.map((g) => (
          <Link
            key={g.id}
            href={`/app/groups/${g.id}`}
            className="rounded-xl border border-zinc-200 bg-white p-4 hover:bg-zinc-50"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-base font-bold">{g.name}</div>
                <div className="mt-1 text-sm text-zinc-700">
                  {g.members} members • {g.openMarkets} open markets
                </div>
              </div>
              <div className="rounded-full bg-zinc-900 px-2 py-1 text-xs font-semibold text-white">
                Open
              </div>
            </div>
          </Link>
        ))}
      </div>

      {/* floating + new bet button */}
      <Link
        href="/app/groups/group-1/new"
        className="fixed bottom-6 right-6 rounded-full bg-zinc-900 px-5 py-3 text-sm font-extrabold text-white shadow-lg"
        aria-label="New Bet"
      >
        + New Bet
      </Link>
    </div>
  );
}