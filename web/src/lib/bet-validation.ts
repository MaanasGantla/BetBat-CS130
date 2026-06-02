// pure validation for POST /api/v1/markets/:id/bets

const MAX_BET_AMOUNT = 100_000;

export type BetCreateInput = {
  outcome: boolean;
  amount: number;
};

export type BetValidationError = { field: string; message: string };

export type BetValidationResult =
  | { ok: true; value: BetCreateInput }
  | { ok: false; errors: BetValidationError[] };

export function validateBetCreate(body: unknown): BetValidationResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return {
      ok: false,
      errors: [{ field: "_root", message: "Body must be a JSON object" }],
    };
  }

  const b = body as Record<string, unknown>;
  const errors: BetValidationError[] = [];

  if (typeof b.outcome !== "boolean") {
    errors.push({
      field: "outcome",
      message: "outcome is required and must be a boolean (true = YES, false = NO)",
    });
  }

  if (typeof b.amount !== "number" || !Number.isInteger(b.amount)) {
    errors.push({
      field: "amount",
      message: "amount is required and must be an integer",
    });
  } else if (b.amount <= 0) {
    errors.push({ field: "amount", message: "amount must be greater than zero" });
  } else if (b.amount > MAX_BET_AMOUNT) {
    errors.push({ field: "amount", message: `amount must be at most ${MAX_BET_AMOUNT}` });
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      outcome: b.outcome as boolean,
      amount: b.amount as number,
    },
  };
}

// parimutuel payout preview — how many coins a winner would receive
// winPool: current pool for the chosen side (before this bet)
// totalPool: combined yes+no pool (before this bet)
export function payoutPreview(stake: number, winPool: number, totalPool: number): number {
  return Math.round((stake / (winPool + stake)) * (totalPool + stake));
}
