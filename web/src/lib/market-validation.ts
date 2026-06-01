// Pure validation for POST /api/v1/markets request bodies.
//
// Spec interpretation B is active: the creator picks YES or NO with their
// opening wager, the full stake goes into the chosen pool, and creators
// may also bet on their own market.
//
// To revert to interpretation A (creator stake is a 50/50 seed, creator
// cannot pick a side or bet later):
//   1) Make `creatorOutcome` optional in `validateMarketCreate` — accept
//      undefined and drop it from the returned `value`
//   2) In `route.ts`, omit the second arg to `splitOpeningStake` and remove
//      the Bet doc write
//   3) In `new/page.tsx`, remove the YES/NO toggle and the related state
//   4) In `groups/[id]/page.tsx`, re-add the creator-cannot-bet branch
//   5) In bet placement (#13), re-add the 403 self-bet check
//
// `splitOpeningStake` supports both modes — pass an outcome for B, or omit
// it for A's 50/50 seed.

const MAX_TEXT_LENGTH = 280;
const MAX_OPENING_STAKE = 100_000;

// Minimum future-distance for market deadlines in production.
// Demo / dev environments can opt out via ALLOW_SHORT_DEADLINES=true at the
// route layer (see /api/v1/markets/route.ts).
export const MIN_DEADLINE_FUTURE_MS = 60 * 60 * 1000; // 1 hour

export type MarketValidateOptions = {
  // When true, the MIN_DEADLINE_FUTURE_MS gate is skipped — any future-dated
  // deadline is accepted. Used in demo seed scripts and rehearsals.
  allowShortDeadlines?: boolean;
};

export type MarketCreateInput = {
  groupId: string;
  question: string;
  winCondition: string;
  loseCondition: string;
  deadline: string; // ISO date string from JSON
  openingStake: number; // creator's wager
  creatorOutcome: boolean; // true = YES, false = NO
};

export type ValidationError = { field: string; message: string };

export type ValidationResult =
  | { ok: true; value: MarketCreateInput & { deadlineDate: Date } }
  | { ok: false; errors: ValidationError[] };

export function validateMarketCreate(
  body: unknown,
  options: MarketValidateOptions = {},
): ValidationResult {
  if (typeof body !== "object" || body === null) {
    return {
      ok: false,
      errors: [{ field: "_root", message: "Body must be a JSON object" }],
    };
  }

  const b = body as Record<string, unknown>;
  const errors: ValidationError[] = [];

  // Required string fields.
  for (const field of ["groupId", "question", "winCondition", "loseCondition"] as const) {
    const v = b[field];
    if (typeof v !== "string" || v.trim().length === 0) {
      errors.push({
        field,
        message: `${field} is required and must be a non-empty string`,
      });
    } else if (v.length > MAX_TEXT_LENGTH) {
      errors.push({
        field,
        message: `${field} must be at most ${MAX_TEXT_LENGTH} characters`,
      });
    }
  }

  // Deadline: ISO date string, must parse, must be in the future.
  let deadlineDate: Date | null = null;
  if (typeof b.deadline !== "string") {
    errors.push({
      field: "deadline",
      message: "deadline is required and must be an ISO date string",
    });
  } else {
    const parsed = new Date(b.deadline);
    const now = Date.now();
    if (Number.isNaN(parsed.getTime())) {
      errors.push({ field: "deadline", message: "deadline must be a valid ISO date string" });
    } else if (parsed.getTime() <= now) {
      errors.push({ field: "deadline", message: "deadline must be in the future" });
    } else if (
      !options.allowShortDeadlines &&
      parsed.getTime() - now < MIN_DEADLINE_FUTURE_MS
    ) {
      errors.push({
        field: "deadline",
        message: `deadline must be at least ${MIN_DEADLINE_FUTURE_MS / 60_000} minutes in the future`,
      });
    } else {
      deadlineDate = parsed;
    }
  }

  // Opening stake: positive integer up to MAX_OPENING_STAKE.
  if (typeof b.openingStake !== "number" || !Number.isInteger(b.openingStake)) {
    errors.push({
      field: "openingStake",
      message: "openingStake is required and must be an integer",
    });
  } else if (b.openingStake <= 0) {
    errors.push({ field: "openingStake", message: "openingStake must be greater than zero" });
  } else if (b.openingStake > MAX_OPENING_STAKE) {
    errors.push({
      field: "openingStake",
      message: `openingStake must be at most ${MAX_OPENING_STAKE}`,
    });
  }

  // Creator's chosen outcome: required boolean (true = YES, false = NO).
  if (typeof b.creatorOutcome !== "boolean") {
    errors.push({
      field: "creatorOutcome",
      message: "creatorOutcome is required and must be a boolean (true = YES, false = NO)",
    });
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      groupId: (b.groupId as string).trim(),
      question: (b.question as string).trim(),
      winCondition: (b.winCondition as string).trim(),
      loseCondition: (b.loseCondition as string).trim(),
      deadline: b.deadline as string,
      openingStake: b.openingStake as number,
      creatorOutcome: b.creatorOutcome as boolean,
      deadlineDate: deadlineDate as Date,
    },
  };
}

// Splits the creator's opening stake across the two pools.
//
// • outcome = true  → interpretation B, full stake on YES
// • outcome = false → interpretation B, full stake on NO
// • outcome = undefined → interpretation A, 50/50 seed across both pools
//
// Odd stakes in interpretation A give the extra coin to noPool (arbitrary).
export function splitOpeningStake(
  stake: number,
  outcome?: boolean,
): { yesPool: number; noPool: number } {
  if (outcome === true) return { yesPool: stake, noPool: 0 };
  if (outcome === false) return { yesPool: 0, noPool: stake };
  // Interpretation A fallback: split the seed 50/50.
  const yesPool = Math.floor(stake / 2);
  return { yesPool, noPool: stake - yesPool };
}

// Calculates the parimutuel payout for a winning bet.
// Uses Math.floor to prevent floating point precision from creating fractional coins.
export function calculatePayout(stake: number, winningPool: number, totalPool: number): number {
  if (winningPool <= 0) return stake;
  return Math.floor((stake / winningPool) * totalPool);
}
