import Link from "next/link";

const demoMarkets = [
  {
    id: "market-1",
    question: "Mike can't eat the whole pizza",
    winCondition: "Mike finishes the entire pizza",
    loseCondition: "Mike leaves at least one slice",
    deadline: "Apr 25, 2026 • 8:00 PM",
    yesPool: 340,
    noPool: 160,
    recentBets: [
      { user: "Arnav", outcome: "Yes", amount: 100 },
      { user: "Skylar", outcome: "No", amount: 80 },
      { user: "Dhruv", outcome: "Yes", amount: 120 },
    ],
  },
  {
    id: "market-2",
    question: "CS130 midterm avg will be above 80",
    winCondition: "Class average ≥ 80",
    loseCondition: "Class average < 80",
    deadline: "Apr 30, 2026 • 11:59 PM",
    yesPool: 200,
    noPool: 300,
    recentBets: [
      { user: "Imaan", outcome: "No", amount: 150 },
      { user: "Maanas", outcome: "Yes", amount: 200 },
    ],
  },
];

const groupNames: Record<string, string> = {
  "group-1": "Roommates",
  "group-2": "CS130 Team 11",
  "group-3": "Soccer Friends",
};

function oddsLabel(pool: number, total: number) {
  if (total === 0) return "—";
  return Math.round((pool / total) * 100) + "%";
}

export default async function GroupFeedPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const groupName = groupNames[id] ?? id;

  return (
    <div className="relative">
      <div className="mb-5">
        <h1 className="text-2xl font-extrabold">{groupName}</h1>
        <p className="mt-1 text-sm text-zinc-500">Open markets · demo data</p>
      </div>

      <div className="flex flex-col gap-4">
        {demoMarkets.map((m) => {
          const total = m.yesPool + m.noPool;
          return (
            <div key={m.id} className="rounded-xl border border-zinc-200 bg-white p-5">
              <div className="mb-3">
                <div className="text-base font-bold">{m.question}</div>
                <div className="mt-1 text-xs text-zinc-500">Closes {m.deadline}</div>
              </div>

              <div className="mb-4 grid grid-cols-2 gap-3">
                <button className="rounded-lg border-2 border-emerald-500 bg-emerald-50 px-4 py-3 text-left">
                  <div className="text-xs font-semibold text-emerald-700">YES</div>
                  <div className="mt-0.5 text-lg font-extrabold text-emerald-900">
                    {oddsLabel(m.yesPool, total)}
                  </div>
                  <div className="text-xs text-zinc-500">{m.yesPool} coins in pool</div>
                </button>
                <button className="rounded-lg border-2 border-red-400 bg-red-50 px-4 py-3 text-left">
                  <div className="text-xs font-semibold text-red-700">NO</div>
                  <div className="mt-0.5 text-lg font-extrabold text-red-900">
                    {oddsLabel(m.noPool, total)}
                  </div>
                  <div className="text-xs text-zinc-500">{m.noPool} coins in pool</div>
                </button>
              </div>

              <div className="border-t border-zinc-100 pt-3">
                <div className="mb-1.5 text-xs font-semibold text-zinc-400">Recent bets</div>
                <div className="flex flex-col gap-1">
                  {m.recentBets.map((b, i) => (
                    <div key={i} className="flex items-center justify-between text-sm">
                      <span className="font-medium text-zinc-800">{b.user}</span>
                      <span
                        className={[
                          "font-semibold",
                          b.outcome === "Yes" ? "text-emerald-600" : "text-red-500",
                        ].join(" ")}
                      >
                        {b.outcome} · {b.amount} coins
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <Link
        href={`/app/groups/${id}/new`}
        className="fixed bottom-6 right-6 rounded-full bg-zinc-900 px-5 py-3 text-sm font-extrabold text-white shadow-lg"
        aria-label="New Bet"
      >
        + New Bet
      </Link>
    </div>
  );
}
